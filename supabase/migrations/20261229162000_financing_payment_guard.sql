-- Lock the parent first, even when it still appears payable in this snapshot.
-- This also covers payments or credit notes inserted through non-UI paths.
create function public.check_invoice_financing_links() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare inv_id uuid; current_status text;
begin
  if tg_table_name='invoice_payments' then inv_id := new.invoice_id;
  else inv_id := new.credited_invoice_id;
  end if;
  select status into current_status from public.invoices where company_id=new.company_id and id=inv_id for update;
  if not found or current_status in ('assigned','pledged','financing_pending') then
    raise exception 'Payment or credit requires financing reconciliation';
  end if;
  return new;
end $$;
revoke all on function public.check_invoice_financing_links() from public,anon,authenticated;
create trigger check_invoice_payment_financing before insert or update of invoice_id,company_id on public.invoice_payments
  for each row execute function public.check_invoice_financing_links();
create trigger check_invoice_credit_financing before insert or update of credited_invoice_id,company_id on public.invoices
  for each row when (new.credited_invoice_id is not null) execute function public.check_invoice_financing_links();

-- Release legacy expired applications that had no live offer left.
with released as (
  update public.invoice_financing_applications a set status='cancelled',updated_at=now()
    where a.status='offer_created'
    and exists(select from public.invoice_financing_offers o where o.company_id=a.company_id and o.application_id=a.id and o.status='expired')
    and not exists(select from public.invoice_financing_offers o where o.company_id=a.company_id and o.application_id=a.id and o.status in ('open','accepted'))
  returning a.id,a.company_id
)
insert into public.invoice_financing_events(company_id,application_id,event_type,status_from,status_to)
  select company_id,id,'offer_expired','offer_created','cancelled' from released;
