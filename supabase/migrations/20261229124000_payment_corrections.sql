BEGIN;

-- F48. Classify in the very statement that settlement uses to link the bank row.
-- Normal payment reversal clears the pointers and resets is_business to NULL.
CREATE FUNCTION public.classify_linked_payment()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.journal_entry_id IS NOT NULL AND (NEW.invoice_id IS NOT NULL OR NEW.supplier_invoice_id IS NOT NULL) THEN
    NEW.is_business := true;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER classify_linked_payment
  BEFORE INSERT OR UPDATE OF journal_entry_id, invoice_id, supplier_invoice_id ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.classify_linked_payment();

-- F49. A registration also has a source backlink if the caller failed to save
-- the pointer after posting. Guard it before the invoice's ON DELETE CASCADE.
CREATE FUNCTION public.guard_posted_supplier_invoice_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.registration_journal_entry_id IS NOT NULL OR OLD.payment_journal_entry_id IS NOT NULL
     OR OLD.reversed_at IS NOT NULL OR OLD.paid_amount > 0
     OR EXISTS (SELECT FROM public.supplier_invoice_payments WHERE company_id = OLD.company_id AND supplier_invoice_id = OLD.id)
     OR EXISTS (SELECT FROM public.journal_entries WHERE company_id = OLD.company_id AND source_id = OLD.id
       AND source_type = 'supplier_invoice_registered' AND status IN ('posted','reversed')) THEN
    RAISE EXCEPTION 'SUPPLIER_INVOICE_BOOKED' USING ERRCODE = '23514';
  END IF;
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_posted_supplier_invoice_delete() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_posted_supplier_invoice_delete BEFORE DELETE ON public.supplier_invoices
  FOR EACH ROW EXECUTE FUNCTION public.guard_posted_supplier_invoice_delete();

-- A complete mirror of the immutable source, posted by the existing journal
-- engine. No caller-supplied amounts, dates or account numbers.
CREATE FUNCTION public.__reverse_settlement_source(p_company_id uuid, p_actor_user_id uuid, p_entry_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp
AS $$
DECLARE
  v_entry public.journal_entries%ROWTYPE;
  v_lines jsonb;
BEGIN
  SELECT * INTO STRICT v_entry FROM public.journal_entries
    WHERE id = p_entry_id AND company_id = p_company_id AND status = 'posted' FOR UPDATE;
  SELECT jsonb_agg(to_jsonb(l) || jsonb_build_object(
    'debit_amount', l.credit_amount, 'credit_amount', l.debit_amount,
    'amount_in_currency', -l.amount_in_currency
  ) ORDER BY l.sort_order, l.id) INTO v_lines
  FROM public.journal_entry_lines l WHERE l.journal_entry_id = v_entry.id;
  RETURN (public.reverse_journal_entry_v2(p_company_id, p_actor_user_id, p_entry_id,
    jsonb_build_object(
      'fiscal_period_id', v_entry.fiscal_period_id, 'entry_date', v_entry.entry_date,
      'description', concat('Storno ', v_entry.voucher_series, v_entry.voucher_number, ' – ', v_entry.description),
      'voucher_series', v_entry.voucher_series, 'source_type', 'storno',
      'source_id', v_entry.id, 'lines', v_lines
    ), v_entry.entry_date
  )->>'reversal_entry_id')::uuid;
END;
$$;
REVOKE ALL ON FUNCTION public.__reverse_settlement_source(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.cancel_registered_supplier_invoice(
  p_company_id uuid, p_actor_user_id uuid, p_invoice_id uuid, p_registration_id uuid
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_invoice public.supplier_invoices%ROWTYPE;
  v_storno uuid;
BEGIN
  PERFORM public.require_service_role();
  SELECT * INTO STRICT v_invoice FROM public.supplier_invoices WHERE company_id = p_company_id
    AND id = p_invoice_id AND registration_journal_entry_id = p_registration_id
    AND status = 'registered' AND NOT is_credit_note AND paid_amount = 0
    AND payment_journal_entry_id IS NULL AND transaction_id IS NULL FOR UPDATE;
  IF EXISTS (SELECT FROM public.supplier_invoice_payments WHERE company_id = p_company_id AND supplier_invoice_id = p_invoice_id)
     OR EXISTS (SELECT FROM public.supplier_invoices WHERE company_id = p_company_id AND credited_invoice_id = p_invoice_id AND status <> 'reversed')
     OR NOT EXISTS (SELECT FROM public.journal_entries WHERE company_id = p_company_id AND id = p_registration_id
                    AND source_type = 'supplier_invoice_registered' AND source_id = p_invoice_id AND status = 'posted') THEN
    RAISE EXCEPTION 'SUPPLIER_INVOICE_NOT_CANCELLABLE' USING ERRCODE = '23514';
  END IF;
  -- reverse_journal_entry_v2 checks actor membership, period locks and balance.
  v_storno := public.__reverse_settlement_source(p_company_id, p_actor_user_id, p_registration_id);
  UPDATE public.supplier_invoices SET status = 'reversed', reversed_at = now(), remaining_amount = 0
    WHERE id = v_invoice.id AND company_id = p_company_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'SUPPLIER_INVOICE_CHANGED'; END IF;
  RETURN v_storno;
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_registered_supplier_invoice(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_registered_supplier_invoice(uuid, uuid, uuid, uuid) TO service_role;

-- F99. Only the historical SEK mismatch with a provable receivable, one
-- payment and its original bank debit can be repaired automatically.
CREATE FUNCTION public.correct_cash_invoice_payment(
  p_company_id uuid, p_actor_user_id uuid, p_payment_id uuid, p_original_id uuid
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_payment public.invoice_payments%ROWTYPE;
  v_invoice public.invoices%ROWTYPE;
  v_old public.journal_entries%ROWTYPE;
  v_new public.journal_entries%ROWTYPE;
  v_storno uuid;
  v_bank text := '1930';
BEGIN
  PERFORM public.require_service_role();
  SELECT * INTO STRICT v_payment FROM public.invoice_payments
    WHERE id = p_payment_id AND company_id = p_company_id AND journal_entry_id = p_original_id
      AND amount > 0 AND currency = 'SEK' FOR UPDATE;
  SELECT * INTO STRICT v_invoice FROM public.invoices
    WHERE id = v_payment.invoice_id AND company_id = p_company_id AND currency = 'SEK'
      AND status IN ('paid','partially_paid') AND paid_amount >= v_payment.amount FOR UPDATE;
  SELECT * INTO STRICT v_old FROM public.journal_entries
    WHERE id = p_original_id AND company_id = p_company_id AND status = 'posted'
      AND source_type = 'invoice_cash_payment' AND source_id = v_invoice.id
      AND entry_date = v_payment.payment_date FOR UPDATE;
  PERFORM 1 FROM public.journal_entries WHERE company_id = p_company_id AND id = v_invoice.journal_entry_id
    AND source_id = v_invoice.id AND source_type = 'invoice_created' AND status = 'posted' FOR UPDATE;
  IF NOT FOUND OR (SELECT sum(debit_amount - credit_amount) FROM public.journal_entry_lines
    WHERE journal_entry_id = v_invoice.journal_entry_id AND account_number = '1510') IS DISTINCT FROM v_invoice.total
    OR EXISTS (SELECT FROM public.invoice_payments WHERE company_id = p_company_id
      AND journal_entry_id = p_original_id AND id <> p_payment_id) THEN
    RAISE EXCEPTION 'INVOICE_RECEIVABLE_MISMATCH' USING ERRCODE = '23514';
  END IF;
  IF v_payment.transaction_id IS NOT NULL THEN
    SELECT coalesce(c.ledger_account, '1930') INTO STRICT v_bank FROM public.transactions t
      LEFT JOIN public.cash_accounts c ON c.id = t.cash_account_id AND c.company_id = t.company_id
      WHERE t.id = v_payment.transaction_id AND t.company_id = p_company_id
        AND t.invoice_id = v_invoice.id AND t.journal_entry_id = p_original_id
        AND t.currency = 'SEK' AND t.amount = v_payment.amount FOR UPDATE OF t;
  END IF;
  IF (SELECT sum(debit_amount - credit_amount) FROM public.journal_entry_lines
      WHERE journal_entry_id = p_original_id AND account_number = v_bank) IS DISTINCT FROM v_payment.amount
    OR EXISTS (SELECT FROM public.journal_entry_lines WHERE journal_entry_id = p_original_id
      AND account_number <> v_bank AND account_number NOT LIKE '3%' AND account_number NOT LIKE '26%')
    OR EXISTS (SELECT FROM public.transactions WHERE company_id = p_company_id
      AND journal_entry_id = p_original_id AND id IS DISTINCT FROM v_payment.transaction_id) THEN
    RAISE EXCEPTION 'INVOICE_CASH_MISMATCH_UNSUPPORTED' USING ERRCODE = '23514';
  END IF;
  v_storno := public.__reverse_settlement_source(p_company_id, p_actor_user_id, v_old.id);
  v_new := public.create_planned_draft_entry(p_company_id, p_actor_user_id, jsonb_build_object(
      'fiscal_period_id', v_old.fiscal_period_id, 'entry_date', v_payment.payment_date,
      'description', concat('Rättad inbetalning faktura ', v_invoice.invoice_number),
      'source_type', 'invoice_paid', 'source_id', v_invoice.id, 'voucher_series', v_old.voucher_series,
      'lines', jsonb_build_array(
        jsonb_build_object('account_number', v_bank, 'debit_amount', v_payment.amount, 'credit_amount', 0),
        jsonb_build_object('account_number', '1510', 'debit_amount', 0, 'credit_amount', v_payment.amount)
      )), ARRAY['invoice_paid'], v_payment.payment_date, v_invoice.id, 'INVOICE_PAID_FAILED');
  UPDATE public.journal_entries SET correction_of_id = v_old.id WHERE id = v_new.id AND company_id = p_company_id;
  PERFORM public.commit_journal_entry(p_company_id, v_new.id, 'atomic_correction', NULL, 'user', NULL);

  UPDATE public.invoice_payments SET journal_entry_id = v_new.id WHERE id = p_payment_id
    AND company_id = p_company_id AND invoice_id = v_invoice.id AND journal_entry_id = p_original_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'PAYMENT_RELINK_FAILED'; END IF;
  UPDATE public.invoices SET payment_journal_entry_id = v_new.id
    WHERE id = v_invoice.id AND company_id = p_company_id
      AND (payment_journal_entry_id = p_original_id OR
        (payment_journal_entry_id IS NULL AND paid_amount = v_payment.amount));
  IF v_payment.transaction_id IS NOT NULL THEN
    UPDATE public.transactions SET journal_entry_id = v_new.id WHERE id = v_payment.transaction_id
      AND company_id = p_company_id AND invoice_id = v_invoice.id AND journal_entry_id = p_original_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'BANK_RELINK_FAILED'; END IF;
  END IF;
  RETURN jsonb_build_object('storno_journal_entry_id', v_storno, 'new_journal_entry_id', v_new.id);
END;
$$;
REVOKE ALL ON FUNCTION public.correct_cash_invoice_payment(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.correct_cash_invoice_payment(uuid, uuid, uuid, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
