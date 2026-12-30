-- A customer may be archived, but deleting it must never detach an invoice,
-- including drafts. Defer the check for whole-company cascade deletes.
alter table public.invoices
  drop constraint invoices_customer_id_fkey,
  add constraint invoices_customer_id_fkey foreign key (customer_id)
    references public.customers(id) on delete no action deferrable initially deferred;

create or replace function public.preserve_first_customer_archive()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if old.archived_at is not null and new.archived_at is not null then
    new.archived_at := old.archived_at;
  end if;
  return new;
end;
$$;
create trigger preserve_first_customer_archive
before update of archived_at on public.customers
for each row execute function public.preserve_first_customer_archive();

create or replace function public.check_new_invoice_customer()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and new.customer_id is not distinct from old.customer_id
    and new.company_id is not distinct from old.company_id then
    return new;
  end if;
  if new.customer_id is not null then
    perform 1 from public.customers
      where company_id = new.company_id and id = new.customer_id and archived_at is null
      for share;
    if not found then
      raise exception 'Customer is missing or archived' using errcode = '23503';
    end if;
  end if;
  return new;
end;
$$;
create trigger check_new_invoice_customer
before insert or update of customer_id, company_id on public.invoices
for each row execute function public.check_new_invoice_customer();
