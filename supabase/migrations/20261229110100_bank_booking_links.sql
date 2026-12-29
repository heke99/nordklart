-- A direct bank voucher and a collection voucher both acquire the bank row
-- before consuming its amount. Keep N:1 links in the junction. The direct
-- pointer belongs to the single-source flow only.
CREATE FUNCTION public.anchor_posted_bank_voucher()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $$
DECLARE
  tx public.transactions%ROWTYPE;
  bank_account text := '1930';
  expected numeric;
  net numeric;
  original numeric;
  valid_currency boolean;
BEGIN
  SELECT * INTO STRICT tx FROM public.transactions
    WHERE id = NEW.source_id AND company_id = NEW.company_id FOR UPDATE;
  IF tx.journal_entry_id IS NOT NULL AND tx.journal_entry_id <> NEW.id
     AND NOT EXISTS (SELECT 1 FROM public.journal_entries
       WHERE id = tx.journal_entry_id AND company_id = NEW.company_id AND status = 'reversed') THEN
    RAISE EXCEPTION 'Bankraden är redan bokförd' USING ERRCODE = '23505';
  END IF;
  IF EXISTS (SELECT 1 FROM public.transaction_voucher_links
        WHERE transaction_id = tx.id AND company_id = tx.company_id)
     OR EXISTS (SELECT 1 FROM public.invoice_payments
        WHERE transaction_id = tx.id AND company_id = tx.company_id)
     OR EXISTS (SELECT 1 FROM public.supplier_invoice_payments
        WHERE transaction_id = tx.id AND company_id = tx.company_id) THEN
    RAISE EXCEPTION 'Bankraden är redan fördelad' USING ERRCODE = '23505';
  END IF;
  IF tx.cash_account_id IS NOT NULL THEN
    SELECT ledger_account INTO STRICT bank_account FROM public.cash_accounts
      WHERE id = tx.cash_account_id AND company_id = tx.company_id;
  END IF;
  expected := CASE WHEN tx.currency = 'SEK' THEN tx.amount
    ELSE coalesce(tx.amount_sek, CASE WHEN tx.exchange_rate > 0 THEN round(tx.amount * tx.exchange_rate, 2) END) END;
  SELECT sum(debit_amount - credit_amount),
         sum(CASE WHEN debit_amount > 0 THEN amount_in_currency ELSE -amount_in_currency END),
         bool_and(coalesce(currency, 'SEK') = tx.currency AND
           (tx.currency = 'SEK' OR coalesce(amount_in_currency, 0) > 0))
    INTO net, original, valid_currency
    FROM public.journal_entry_lines
    WHERE journal_entry_id = NEW.id AND account_number = bank_account;
  IF expected IS NULL OR expected = 0 OR sign(expected) <> sign(tx.amount)
     OR net IS DISTINCT FROM expected OR valid_currency IS NOT TRUE
     OR (tx.currency <> 'SEK' AND original IS DISTINCT FROM tx.amount) THEN
    RAISE EXCEPTION 'Bankkonto, valuta eller belopp stämmer inte med bankraden' USING ERRCODE = '23514';
  END IF;
  UPDATE public.transactions SET journal_entry_id = NEW.id
    WHERE id = tx.id AND company_id = NEW.company_id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER anchor_posted_bank_voucher
  AFTER UPDATE OF status ON public.journal_entries FOR EACH ROW
  WHEN (NEW.status = 'posted' AND OLD.status = 'draft' AND NEW.source_type = 'bank_transaction' AND NEW.source_id IS NOT NULL)
  EXECUTE FUNCTION public.anchor_posted_bank_voucher();

-- Keep the existing RPC signatures, filters and tenant checks. A bank line
-- allocated through the junction cannot be offered as a fresh match.
CREATE OR REPLACE FUNCTION public.get_unlinked_gl_lines(
  p_company_id      UUID,
  p_account_number  TEXT DEFAULT '1930',
  p_date_from       DATE DEFAULT NULL,
  p_date_to         DATE DEFAULT NULL
)
RETURNS TABLE (
  line_id            UUID,
  journal_entry_id   UUID,
  debit_amount       NUMERIC,
  credit_amount      NUMERIC,
  line_description   TEXT,
  entry_date         DATE,
  voucher_number     INT,
  voucher_series     TEXT,
  entry_description  TEXT,
  source_type        TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    jel.id AS line_id,
    je.id AS journal_entry_id,
    jel.debit_amount,
    jel.credit_amount,
    jel.line_description,
    je.entry_date,
    je.voucher_number,
    je.voucher_series,
    je.description AS entry_description,
    je.source_type
  FROM public.journal_entry_lines jel
  JOIN public.journal_entries je ON je.id = jel.journal_entry_id
  WHERE jel.account_number = p_account_number
    AND je.company_id = p_company_id
    AND je.status = 'posted'
    AND je.source_type IS DISTINCT FROM 'opening_balance'
    AND je.source_type IS DISTINCT FROM 'storno'
    AND je.source_type IS DISTINCT FROM 'correction'
    AND (p_date_from IS NULL OR je.entry_date >= p_date_from)
    AND (p_date_to   IS NULL OR je.entry_date <= p_date_to)
    AND NOT EXISTS (
      SELECT 1
      FROM public.transactions t
      WHERE t.journal_entry_id = je.id
        AND t.company_id = p_company_id
      UNION ALL
      SELECT 1 FROM public.transaction_voucher_links v
      WHERE v.journal_entry_id = je.id AND v.company_id = p_company_id
    )
    -- Tenant guard: anon/authenticated may only read their own companies;
    -- service_role and direct/superuser access (no JWT role) bypass.
    AND (
      coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
        NOT IN ('anon', 'authenticated')
      OR je.company_id IN (SELECT public.user_company_ids())
    )
  ORDER BY je.entry_date, je.voucher_number;
$$;

CREATE OR REPLACE FUNCTION public.get_account_gl_lines_for_matching(
  p_company_id      UUID,
  p_account_number  TEXT DEFAULT '1930',
  p_date_from       DATE DEFAULT NULL,
  p_date_to         DATE DEFAULT NULL,
  p_include_matched BOOLEAN DEFAULT false
)
RETURNS TABLE (
  line_id                  UUID,
  journal_entry_id         UUID,
  debit_amount             NUMERIC,
  credit_amount            NUMERIC,
  line_description         TEXT,
  entry_date               DATE,
  voucher_number           INT,
  voucher_series           TEXT,
  entry_description        TEXT,
  source_type              TEXT,
  linked_transaction_count INT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    jel.id AS line_id,
    je.id AS journal_entry_id,
    jel.debit_amount,
    jel.credit_amount,
    jel.line_description,
    je.entry_date,
    je.voucher_number,
    je.voucher_series,
    je.description AS entry_description,
    je.source_type,
    (
      SELECT count(*) FROM (
        SELECT t.id FROM public.transactions t
          WHERE t.journal_entry_id = je.id AND t.company_id = p_company_id
        UNION
        SELECT v.transaction_id FROM public.transaction_voucher_links v
          WHERE v.journal_entry_id = je.id AND v.company_id = p_company_id
      ) linked
    )::int AS linked_transaction_count
  FROM public.journal_entry_lines jel
  JOIN public.journal_entries je ON je.id = jel.journal_entry_id
  WHERE jel.account_number = p_account_number
    AND je.company_id = p_company_id
    AND je.status = 'posted'
    AND je.source_type IS DISTINCT FROM 'opening_balance'
    AND je.source_type IS DISTINCT FROM 'storno'
    AND je.source_type IS DISTINCT FROM 'correction'
    AND (p_date_from IS NULL OR je.entry_date >= p_date_from)
    AND (p_date_to   IS NULL OR je.entry_date <= p_date_to)
    AND (
      p_include_matched
      OR NOT EXISTS (
        SELECT 1
        FROM public.transactions t
        WHERE t.journal_entry_id = je.id
          AND t.company_id = p_company_id
        UNION ALL
        SELECT 1 FROM public.transaction_voucher_links v
        WHERE v.journal_entry_id = je.id AND v.company_id = p_company_id
      )
    )
    -- Tenant guard: anon/authenticated may only read their own companies;
    -- service_role and direct/superuser access (no JWT role) bypass.
    AND (
      coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
        NOT IN ('anon', 'authenticated')
      OR je.company_id IN (SELECT public.user_company_ids())
    )
  ORDER BY je.entry_date, je.voucher_number;
$$;

NOTIFY pgrst, 'reload schema';
