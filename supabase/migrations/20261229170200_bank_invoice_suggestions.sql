-- Suggestions are not accounting entries. Retire obsolete links and keep
-- the oldest suggestion when duplicates already exist.
update public.transactions t set potential_invoice_id=null
where potential_invoice_id is not null and
  (t.is_ignored or t.is_business is not null or t.journal_entry_id is not null or t.invoice_id is not null
   or t.supplier_invoice_id is not null or t.amount<=0 or not exists(
    select from public.invoices i where i.company_id=t.company_id and i.id=t.potential_invoice_id
      and i.status in ('sent','overdue','partially_paid') and i.remaining_amount>0
      and i.credited_invoice_id is null and i.document_type='invoice'));
with ranked as (
  select id,company_id,row_number() over(partition by company_id,potential_invoice_id order by created_at,id) as num
  from public.transactions where potential_invoice_id is not null
)
update public.transactions t set potential_invoice_id=null from ranked r
where t.company_id=r.company_id and t.id=r.id and r.num>1;
create unique index bank_suggestion_per_invoice on public.transactions(company_id,potential_invoice_id)
where potential_invoice_id is not null;

create function public.check_bank_invoice_suggestion() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.is_ignored or new.is_business is not null or new.amount<=0 or
     new.journal_entry_id is not null or new.invoice_id is not null or new.supplier_invoice_id is not null then
    new.potential_invoice_id:=null;
  else
    perform from public.invoices i where i.company_id=new.company_id and i.id=new.potential_invoice_id
      and i.status in ('sent','overdue','partially_paid') and i.remaining_amount>0
      and i.credited_invoice_id is null and i.document_type='invoice' for share;
    if not found then new.potential_invoice_id:=null; end if;
  end if;
  return new;
end $$;
revoke all on function public.check_bank_invoice_suggestion() from public,anon,authenticated;
create trigger check_bank_invoice_suggestion before insert or update of potential_invoice_id,
  is_ignored,is_business,amount,journal_entry_id,invoice_id,supplier_invoice_id,company_id on public.transactions
for each row when (new.potential_invoice_id is not null) execute function public.check_bank_invoice_suggestion();

create function public.release_bank_invoice_suggestions() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  update public.transactions set potential_invoice_id=null
    where company_id=new.company_id and potential_invoice_id=new.id;
  return new;
end $$;
revoke all on function public.release_bank_invoice_suggestions() from public,anon,authenticated;
create trigger release_bank_invoice_suggestions after update of status,remaining_amount on public.invoices
for each row when (new.status not in ('sent','overdue','partially_paid') or new.remaining_amount<=0)
execute function public.release_bank_invoice_suggestions();
