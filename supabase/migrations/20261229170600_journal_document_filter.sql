-- One company-scoped snapshot for attachment counts, exemptions, classification and pagination.
CREATE OR REPLACE FUNCTION public.list_journal_entries_with_documents(
  p_company_id uuid,
  p_period_id uuid,
  p_include_related boolean DEFAULT true,
  p_status text DEFAULT NULL,
  p_date_from date DEFAULT NULL,
  p_date_to date DEFAULT NULL,
  p_sort_date text DEFAULT 'desc',
  p_limit int DEFAULT 50,
  p_offset int DEFAULT 0,
  p_series text DEFAULT NULL,
  p_missing_only boolean DEFAULT false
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
    LEFT JOIN period p ON true
    WHERE je.company_id = p_company_id
      AND (p_series IS NULL OR je.voucher_series = p_series)
      AND (
        p_period_id IS NULL OR je.fiscal_period_id = p_period_id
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
  classified AS (
    SELECT m.*, a.attachment_count, (n.journal_entry_id IS NOT NULL) AS exempt,
           n.reason AS exemption_reason
    FROM matching m
    LEFT JOIN public.journal_entry_no_doc_required n
      ON n.journal_entry_id = m.id AND n.company_id = p_company_id
    CROSS JOIN LATERAL (
      SELECT count(*) AS attachment_count FROM public.document_attachments d
      WHERE d.company_id = p_company_id AND d.journal_entry_id = m.id AND d.is_current_version
    ) a
  ),
  matching_with_total AS (
    SELECT m.*, COUNT(*) OVER () AS total
    FROM classified m
    WHERE NOT p_missing_only OR (
      m.status = 'posted' AND NOT m.exempt AND m.attachment_count = 0
      AND m.source_type IN ('manual', 'bank_transaction', 'supplier_invoice_registered',
        'supplier_invoice_paid', 'supplier_invoice_cash_payment', 'import')
    )
  ),
  paged AS (
    SELECT *
    FROM matching_with_total
    ORDER BY
      CASE WHEN p_sort_date = 'asc'  THEN entry_date END ASC  NULLS LAST,
      CASE WHEN p_sort_date = 'desc' THEN entry_date END DESC NULLS LAST,
      CASE WHEN p_sort_date = 'voucher_desc' THEN voucher_series END DESC,
      CASE WHEN p_sort_date = 'voucher_desc' THEN voucher_number END DESC,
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
        'out_of_period', (p_period_id IS NOT NULL AND p.fiscal_period_id IS DISTINCT FROM p_period_id)
      ) AS entry,
    p.total AS total_count
  FROM paged p
  ORDER BY
    CASE WHEN p_sort_date = 'asc'  THEN p.entry_date END ASC  NULLS LAST,
    CASE WHEN p_sort_date = 'desc' THEN p.entry_date END DESC NULLS LAST,
    CASE WHEN p_sort_date = 'voucher_desc' THEN p.voucher_series END DESC,
    CASE WHEN p_sort_date = 'voucher_desc' THEN p.voucher_number END DESC,
    p.voucher_series,
    p.voucher_number, p.id;
$$;

REVOKE ALL ON FUNCTION public.list_journal_entries_with_documents(uuid,uuid,boolean,text,date,date,text,integer,integer,text,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_journal_entries_with_documents(uuid,uuid,boolean,text,date,date,text,integer,integer,text,boolean) TO authenticated, service_role;
