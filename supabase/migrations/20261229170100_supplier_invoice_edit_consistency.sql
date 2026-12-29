-- Normalize references identically for creation and editing. Explicitly
-- acknowledged duplicate references on new invoices remain supported.
alter table public.supplier_invoices add column payment_reference_digits text
  generated always as (regexp_replace(payment_reference,'[^0-9]','','g')) stored;
create index supplier_invoices_reference_digits
  on public.supplier_invoices(company_id,supplier_id,payment_reference_digits)
  where status not in ('credited','reversed');

create function public.check_supplier_invoice_edit() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare ref text := regexp_replace(new.payment_reference,'[^0-9]','','g');
begin
  if old.invoice_date is distinct from new.invoice_date and
    (old.registration_journal_entry_id is not null or old.payment_journal_entry_id is not null) then
    raise exception 'Posted supplier invoice date must be corrected by reversal' using errcode='23514';
  end if;
  if length(ref)>=4 and ref is distinct from old.payment_reference_digits then
    perform pg_advisory_xact_lock(hashtextextended(new.company_id::text || new.supplier_id::text || ref, 0));
    if exists(select from public.supplier_invoices i
      where i.company_id=new.company_id and i.supplier_id=new.supplier_id and i.id<>new.id
      and i.payment_reference_digits=ref and i.status not in ('credited','reversed')) then
      raise exception 'Duplicate supplier payment reference' using errcode='23505',constraint='supplier_invoices_reference_digits';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.check_supplier_invoice_edit() from public,anon,authenticated;
create trigger check_supplier_invoice_edit before update of invoice_date,payment_reference
on public.supplier_invoices for each row execute function public.check_supplier_invoice_edit();
