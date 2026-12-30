-- F64/F202. Replace header and lines in one statement transaction. RLS
-- applies to the caller. Never take invoice identity, status, numbering,
-- payment or journal links from the supplied data.
CREATE FUNCTION public.replace_invoice_draft(
  p_company_id uuid, p_invoice_id uuid, p_fields jsonb, p_items jsonb
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  draft public.invoices%ROWTYPE;
BEGIN
  SELECT * INTO draft FROM public.invoices
    WHERE id = p_invoice_id AND company_id = p_company_id AND status = 'draft'
      AND journal_entry_id IS NULL AND NOT coalesce(is_self_billed, false)
    FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'INVOICE_ITEMS_REQUIRED' USING ERRCODE = '23514';
  END IF;
  -- Preserve omitted fields, including ore_rounding, on a partial edit.
  draft := jsonb_populate_record(draft, p_fields);
  IF NOT EXISTS (SELECT FROM public.customers WHERE id = draft.customer_id AND company_id = p_company_id)
     OR EXISTS (
       SELECT FROM jsonb_populate_recordset(NULL::public.invoice_items, p_items) i
       WHERE i.article_id IS NOT NULL AND NOT EXISTS (
         SELECT FROM public.articles a WHERE a.id = i.article_id AND a.company_id = p_company_id
       )
     ) THEN
    RAISE EXCEPTION 'INVOICE_REFERENCE_INVALID' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT FROM jsonb_populate_recordset(NULL::public.invoice_items, p_items) i
    WHERE i.revenue_account IS NOT NULL AND NOT EXISTS (
      SELECT FROM public.chart_of_accounts a WHERE a.company_id = p_company_id
        AND a.account_number = i.revenue_account AND a.account_class = 3 AND a.is_active
    )
  ) THEN
    RAISE EXCEPTION 'INVOICE_CREATE_REVENUE_ACCOUNT_INVALID' USING ERRCODE = '23514';
  END IF;
  UPDATE public.invoices SET
    customer_id = draft.customer_id,
    invoice_date = draft.invoice_date,
    due_date = draft.due_date,
    delivery_date = draft.delivery_date,
    currency = draft.currency,
    exchange_rate = draft.exchange_rate,
    exchange_rate_date = draft.exchange_rate_date,
    subtotal = draft.subtotal,
    subtotal_sek = draft.subtotal_sek,
    vat_amount = draft.vat_amount,
    vat_amount_sek = draft.vat_amount_sek,
    total = draft.total,
    total_sek = draft.total_sek,
    remaining_amount = draft.remaining_amount,
    vat_treatment = draft.vat_treatment,
    vat_rate = draft.vat_rate,
    moms_ruta = draft.moms_ruta,
    sale_type = draft.sale_type,
    reverse_charge_text = draft.reverse_charge_text,
    your_reference = draft.your_reference,
    our_reference = draft.our_reference,
    notes = draft.notes,
    ore_rounding = draft.ore_rounding,
    document_type = draft.document_type,
    deduction_total = draft.deduction_total,
    deduction_personnummer_encrypted = draft.deduction_personnummer_encrypted,
    deduction_personnummer_last4 = draft.deduction_personnummer_last4,
    updated_at = now()
  WHERE id = p_invoice_id AND company_id = p_company_id;
  IF NOT FOUND THEN RETURN false; END IF;

  DELETE FROM public.invoice_items WHERE invoice_id = p_invoice_id;
  INSERT INTO public.invoice_items (
    invoice_id, sort_order, line_type, description, quantity, unit,
    unit_price, line_total, vat_rate, vat_amount, article_id,
    revenue_account, deduction_type, deduction_amount, labor_hours, work_type,
    housing_designation, apartment_number, accrual_period_start, accrual_period_end, accrual_balance_account
  )
  SELECT p_invoice_id, i.sort_order, i.line_type, i.description, i.quantity, i.unit,
    i.unit_price, i.line_total, i.vat_rate, i.vat_amount, i.article_id,
    i.revenue_account, i.deduction_type, i.deduction_amount, i.labor_hours, i.work_type,
    i.housing_designation, i.apartment_number, i.accrual_period_start, i.accrual_period_end, i.accrual_balance_account
  FROM jsonb_populate_recordset(NULL::public.invoice_items, p_items) i;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.replace_invoice_draft(uuid, uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_invoice_draft(uuid, uuid, jsonb, jsonb) TO authenticated, service_role;
