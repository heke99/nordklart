-- Copy the validated source under one lock. A failure (including numbering)
-- rolls back the header, all lines, cancellation and counter together.
create or replace function public.convert_proforma_invoice(
  p_company_id uuid, p_proforma_id uuid, p_updated_at timestamptz,
  p_invoice_date date, p_exchange_rate numeric, p_rate_date date
) returns uuid language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  src public.invoices%rowtype;
  target uuid;
  subtotal_sum numeric;
  vat_sum numeric;
begin
  select * into src from public.invoices
    where id=p_proforma_id and company_id=p_company_id for update;
  if not found or src.document_type <> 'proforma' or src.status='cancelled'
    or src.updated_at is distinct from p_updated_at then
    raise exception 'Proforma missing, changed or already converted' using errcode='P0002';
  end if;
  perform 1 from public.invoice_items where invoice_id=src.id for share;
  select sum(line_total), sum(vat_amount) into subtotal_sum, vat_sum
    from public.invoice_items where invoice_id=src.id;
  if subtotal_sum is distinct from src.subtotal or vat_sum is distinct from src.vat_amount
    or src.total <> src.subtotal + src.vat_amount or coalesce(src.deduction_total,0) <> 0
    or p_invoice_date is null or src.due_date < src.invoice_date
    or (src.currency <> 'SEK' and (coalesce(p_exchange_rate,0)<=0 or p_rate_date is null)) then
    raise exception 'Invalid proforma totals, dates or exchange rate' using errcode='22023';
  end if;
  insert into public.invoices(
    user_id,company_id,customer_id,invoice_date,due_date,delivery_date,currency,
    exchange_rate,exchange_rate_date,subtotal,vat_amount,total,subtotal_sek,vat_amount_sek,total_sek,
    remaining_amount,vat_treatment,vat_rate,moms_ruta,sale_type,reverse_charge_text,your_reference,
    our_reference,notes,document_type,converted_from_id,status,ore_rounding,period_start,period_end,reminder_fee_agreed)
  values (
    coalesce(auth.uid(),src.user_id),src.company_id,src.customer_id,p_invoice_date,
    p_invoice_date+(src.due_date-src.invoice_date),src.delivery_date,src.currency,
    p_exchange_rate,p_rate_date,src.subtotal,src.vat_amount,src.total,
    round(src.subtotal*p_exchange_rate,2),round(src.vat_amount*p_exchange_rate,2),round(src.total*p_exchange_rate,2),
    src.total,src.vat_treatment,src.vat_rate,src.moms_ruta,src.sale_type,src.reverse_charge_text,
    src.your_reference,src.our_reference,src.notes,'invoice',src.id,'draft',src.ore_rounding,
    src.period_start,src.period_end,src.reminder_fee_agreed)
  returning id into target;
  insert into public.invoice_items(invoice_id,sort_order,description,quantity,unit,unit_price,line_total,
    vat_rate,vat_amount,revenue_account,article_id,line_type,accrual_period_start,accrual_period_end,accrual_balance_account)
  select target,sort_order,description,quantity,unit,unit_price,line_total,
    vat_rate,vat_amount,revenue_account,article_id,line_type,accrual_period_start,accrual_period_end,accrual_balance_account
    from public.invoice_items where invoice_id=src.id;
  update public.invoices set status='cancelled' where id=src.id and company_id=p_company_id;
  if not found then raise exception 'Failed to cancel proforma'; end if;
  perform public.generate_invoice_number(p_company_id,target,'invoice');
  return target;
end;
$$;
revoke all on function public.convert_proforma_invoice(uuid,uuid,timestamptz,date,numeric,date) from public, anon;
grant execute on function public.convert_proforma_invoice(uuid,uuid,timestamptz,date,numeric,date) to authenticated, service_role;
