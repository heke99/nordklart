-- F104/F105. Stop on existing duplicates for manual reconciliation. Never
-- delete schedules, installments or posted vouchers to resolve ambiguity.
CREATE UNIQUE INDEX accrual_one_supplier_schedule_per_item
  ON public.accrual_schedules(company_id, supplier_invoice_item_id)
  WHERE supplier_invoice_item_id IS NOT NULL AND status <> 'cancelled';
CREATE UNIQUE INDEX accrual_one_customer_schedule_per_item
  ON public.accrual_schedules(company_id, invoice_item_id)
  WHERE invoice_item_id IS NOT NULL AND status <> 'cancelled';
