-- F04. The optional series predicate belongs before both count and page.
BEGIN;
DROP FUNCTION public.list_fiscal_period_entries_with_related(uuid,uuid,boolean,text,date,date,text,integer,integer);
CREATE OR REPLACE FUNCTION public.list_fiscal_period_entries_with_related(
  p_company_id uuid,
  p_period_id uuid,
  p_include_related boolean DEFAULT true,
  p_status text DEFAULT NULL,
  p_date_from date DEFAULT NULL,
  p_date_to date DEFAULT NULL,
  p_sort_date text DEFAULT 'desc',
  p_limit int DEFAULT 50,
  p_offset int DEFAULT 0,
  p_series text DEFAULT NULL
)
RETURNS TABLE (
  entry jsonb,
  total_count bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH period AS (
    SELECT period_start, period_end
    FROM public.fiscal_periods
    WHERE id = p_period_id AND company_id = p_company_id
  ),
  matching AS (
    SELECT je.*
    FROM public.journal_entries je
    CROSS JOIN period p
    WHERE je.company_id = p_company_id
      AND (p_series IS NULL OR je.voucher_series = p_series)
      AND (
        je.fiscal_period_id = p_period_id
        OR (
          p_include_related
          AND je.source_type IN ('invoice_paid','invoice_cash_payment','credit_note')
          AND EXISTS (
            SELECT 1 FROM public.invoices i
            WHERE i.id = je.source_id
              AND i.company_id = p_company_id
              AND i.invoice_date BETWEEN p.period_start AND p.period_end
          )
        )
        OR (
          p_include_related
          AND je.source_type IN ('supplier_invoice_paid','supplier_invoice_cash_payment','supplier_credit_note')
          AND EXISTS (
            SELECT 1 FROM public.supplier_invoices si
            WHERE si.id = je.source_id
              AND si.company_id = p_company_id
              AND si.invoice_date BETWEEN p.period_start AND p.period_end
          )
        )
      )
      AND (p_status IS NULL OR je.status = p_status)
      -- Hide cancelled by default; show them only when caller asks explicitly.
      AND (je.status <> 'cancelled' OR p_status = 'cancelled')
      AND (p_date_from IS NULL OR je.entry_date >= p_date_from)
      AND (p_date_to IS NULL OR je.entry_date <= p_date_to)
  ),
  matching_with_total AS (
    SELECT m.*, COUNT(*) OVER () AS total
    FROM matching m
  ),
  paged AS (
    SELECT *
    FROM matching_with_total
    ORDER BY
      CASE WHEN p_sort_date = 'asc'  THEN entry_date END ASC  NULLS LAST,
      CASE WHEN p_sort_date = 'desc' THEN entry_date END DESC NULLS LAST,
      voucher_series,
      voucher_number, id
    LIMIT p_limit OFFSET p_offset
  )
  SELECT
    (to_jsonb(p.*) - 'total')
      || jsonb_build_object(
        'lines', COALESCE(
          (SELECT jsonb_agg(to_jsonb(l.*) ORDER BY l.sort_order)
             FROM public.journal_entry_lines l
            WHERE l.journal_entry_id = p.id),
          '[]'::jsonb
        ),
        'out_of_period', (p.fiscal_period_id IS DISTINCT FROM p_period_id)
      ) AS entry,
    p.total AS total_count
  FROM paged p
  ORDER BY
    CASE WHEN p_sort_date = 'asc'  THEN p.entry_date END ASC  NULLS LAST,
    CASE WHEN p_sort_date = 'desc' THEN p.entry_date END DESC NULLS LAST,
    p.voucher_series,
    p.voucher_number, p.id;
$$;

REVOKE ALL ON FUNCTION public.list_fiscal_period_entries_with_related(uuid,uuid,boolean,text,date,date,text,integer,integer,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_fiscal_period_entries_with_related(uuid,uuid,boolean,text,date,date,text,integer,integer,text) TO authenticated, service_role;

-- F98. For posting, validate_voucher_date locks the same period FOR SHARE.
-- Recheck the complete interval under an exclusive row lock at save time.
CREATE FUNCTION public.validate_gap_explanation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.assert_company_member_claims(NEW.company_id);
  PERFORM 1 FROM public.fiscal_periods
    WHERE id = NEW.fiscal_period_id AND company_id = NEW.company_id FOR UPDATE;
  IF NOT FOUND OR NEW.voucher_series !~ '^[A-Z]$' OR NEW.gap_start < 1 OR
      NEW.gap_end < NEW.gap_start OR btrim(NEW.explanation) = '' OR
      NOT EXISTS (
        SELECT 1 FROM public.detect_voucher_gaps(NEW.company_id, NEW.fiscal_period_id, NEW.voucher_series) g
        WHERE g.gap_start = NEW.gap_start AND g.gap_end = NEW.gap_end
      ) THEN
    RAISE EXCEPTION 'VOUCHER_GAP_NOT_FOUND' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.validate_gap_explanation() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER validate_gap_explanation BEFORE INSERT OR UPDATE ON public.voucher_gap_explanations
  FOR EACH ROW EXECUTE FUNCTION public.validate_gap_explanation();
NOTIFY pgrst, 'reload schema';
COMMIT;
