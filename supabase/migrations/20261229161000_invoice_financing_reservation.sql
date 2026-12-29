alter table public.invoices drop constraint invoices_status_check;
alter table public.invoices add constraint invoices_status_check check (status in (
  'draft','sent','paid','partially_paid','overdue','cancelled','credited','disputed',
  'collection_ready','written_off','financing_pending','assigned','pledged'));

-- Acceptance is a claim, not evidence that the cash has arrived. A timeout
-- leaves the claim in place until the financier's result has been reconciled.
create function public.claim_financing_offer(
  p_company_id uuid, p_application_id uuid, p_offer_id uuid, p_user_id uuid,
  p_provider_reference text, p_payout numeric, p_fee numeric, p_recourse boolean
) returns text language plpgsql security invoker set search_path = '' as $$
declare a public.invoice_financing_applications%rowtype;
        o public.invoice_financing_offers%rowtype;
        i public.invoices%rowtype;
begin
  select * into a from public.invoice_financing_applications where id=p_application_id
    and company_id=p_company_id and status='offer_created' for update;
  if not found or a.provider_reference is distinct from p_provider_reference then return 'stale'; end if;
  select * into o from public.invoice_financing_offers where id=p_offer_id and company_id=a.company_id
    and application_id=a.id and status='open' for update;
  if not found then return 'stale'; end if;
  if o.valid_until <= clock_timestamp() then
    update public.invoice_financing_offers set status='expired',updated_at=now() where id=o.id and company_id=a.company_id;
    update public.invoice_financing_applications set status='cancelled',updated_at=now() where id=a.id and company_id=a.company_id;
    insert into public.invoice_financing_events(company_id,application_id,event_type,status_from,status_to,created_by)
      values(a.company_id,a.id,'offer_expired','offer_created','cancelled',p_user_id);
    return 'expired';
  end if;
  select * into i from public.invoices where id=a.invoice_id and company_id=a.company_id for update;
  if not found or i.status not in ('sent','overdue') or i.invoice_number is null
    or i.credited_invoice_id is not null or i.total is distinct from a.requested_amount
    or i.remaining_amount is distinct from i.total or coalesce(i.paid_amount,0)<>0
    or coalesce(i.deduction_total,0)<>0 or i.currency is distinct from 'SEK' or a.currency <> 'SEK'
    or i.due_date < current_date-30 or i.due_date > current_date+90
    or exists(select from public.invoices c where c.company_id=i.company_id and c.credited_invoice_id=i.id and c.status <> 'cancelled')
    or exists(select from public.invoice_payments p where p.company_id=i.company_id and p.invoice_id=i.id)
    or exists(select from public.invoice_reminders r where r.company_id=i.company_id and r.invoice_id=i.id
      and (r.send_status='pending' or r.response_type is not null or r.fee_journal_entry_id is not null))
    or o.offered_amount<>i.total or o.recourse<>a.recourse or o.recourse is distinct from p_recourse
    or o.payout_amount is distinct from p_payout or o.fee_amount is distinct from p_fee
    or o.payout_amount<=0 or o.fee_amount<0 or o.payout_amount+o.fee_amount<>i.total
    or not exists(select from public.invoice_financing_providers f where f.slug=a.provider_slug
      and f.status='active' and i.total>=f.min_amount and (f.max_amount is null or i.total<=f.max_amount))
    then return 'stale'; end if;
  update public.invoices set status='financing_pending' where id=i.id and company_id=a.company_id;
  update public.invoice_financing_applications set status='accepted',updated_at=now(),
    metadata=metadata || jsonb_build_object('prior_invoice_status',i.status,'claimed_offer_id',o.id)
    where id=a.id and company_id=a.company_id;
  insert into public.invoice_financing_events(company_id,application_id,event_type,status_from,status_to,payload,created_by)
    values(a.company_id,a.id,'offer_accepted','offer_created','accepted',jsonb_build_object('offer_id',o.id),p_user_id);
  return 'claimed';
end $$;

create function public.resolve_financing_claim(
  p_company_id uuid, p_application_id uuid, p_offer_id uuid, p_user_id uuid,
  p_outcome text, p_journal_entry_id uuid
) returns text language plpgsql security invoker set search_path = '' as $$
declare a public.invoice_financing_applications%rowtype;
        o public.invoice_financing_offers%rowtype; new_status text;
begin
  select * into a from public.invoice_financing_applications where id=p_application_id
    and company_id=p_company_id and status='accepted' and metadata->>'claimed_offer_id'=p_offer_id::text for update;
  if not found then return 'stale'; end if;
  select * into o from public.invoice_financing_offers where id=p_offer_id and company_id=a.company_id
    and application_id=a.id and status='open' for update;
  if not found then return 'stale'; end if;
  if p_outcome='rejected' then
    new_status := a.metadata->>'prior_invoice_status';
  elsif p_outcome='paid_out' then
    new_status := case when a.recourse then 'pledged' else 'assigned' end;
    if not exists(select from public.journal_entries where id=p_journal_entry_id and company_id=a.company_id
      and source_id=a.invoice_id and status='posted') then raise exception 'Missing payout voucher'; end if;
    insert into public.invoice_financing_settlements(company_id,application_id,payout_amount,fee_amount,
      recourse,journal_entry_id) values(a.company_id,a.id,o.payout_amount,o.fee_amount,a.recourse,p_journal_entry_id);
  else raise exception 'Unknown financing result'; end if;
  update public.invoices set status=new_status,remaining_amount=case when new_status='assigned' then 0 else remaining_amount end,
    payment_resolution_status=case when new_status='assigned' then 'resolved' else payment_resolution_status end
    where id=a.invoice_id and company_id=a.company_id and status='financing_pending';
  if not found then raise exception 'Reserved invoice missing'; end if;
  update public.invoice_financing_offers set status=case when p_outcome='rejected' then 'declined' else 'accepted' end,
    updated_at=now() where id=o.id and company_id=a.company_id;
  update public.invoice_financing_applications set status=p_outcome, updated_at=now() where id=a.id and company_id=a.company_id;
  insert into public.invoice_financing_events(company_id,application_id,event_type,status_from,status_to,payload,created_by)
    values(a.company_id,a.id,p_outcome,'accepted',p_outcome,jsonb_build_object('journal_entry_id',p_journal_entry_id,
      'payout_amount',o.payout_amount,'fee_amount',o.fee_amount),p_user_id);
  return p_outcome;
end $$;

-- Existing completed transfers have to be recognised without creating
-- customer payments. Leave previously paid/credited exceptions for review.
update public.invoices i set status=case when a.recourse then 'pledged' else 'assigned' end,
  remaining_amount=case when a.recourse then i.remaining_amount else 0 end,
  payment_resolution_status=case when a.recourse then i.payment_resolution_status else 'resolved' end
from public.invoice_financing_applications a
where i.company_id=a.company_id and i.id=a.invoice_id and a.status in ('paid_out','settled','recourse')
  and i.status in ('sent','overdue') and i.remaining_amount=i.total and i.paid_amount=0;

create function public.guard_financed_invoice() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op='UPDATE' and old.status in ('assigned','pledged','financing_pending')
     and (old.status <> 'financing_pending' or current_user not in ('postgres','service_role')
       or new.status not in ('assigned','pledged','sent','overdue'))
     and (new.status,new.total,new.remaining_amount,new.paid_amount,new.company_id,new.customer_id)
         is distinct from (old.status,old.total,old.remaining_amount,old.paid_amount,old.company_id,old.customer_id)
  then raise exception 'Invoice requires financing reconciliation'; end if;
  if new.status in ('assigned','pledged','financing_pending') and current_user not in ('postgres','service_role')
    then raise exception 'Invalid financing transition'; end if;
  if new.credited_invoice_id is not null and exists(select from public.invoices
    where id=new.credited_invoice_id and company_id=new.company_id and status in ('assigned','pledged','financing_pending') for update)
    then raise exception 'Credit requires financing reconciliation'; end if;
  return new;
end $$;
create trigger guard_financed_invoice before update or insert on public.invoices
for each row execute function public.guard_financed_invoice();

revoke all on function public.guard_financed_invoice() from public,anon,authenticated;
revoke all on function public.claim_financing_offer(uuid,uuid,uuid,uuid,text,numeric,numeric,boolean) from public,anon,authenticated;
revoke all on function public.resolve_financing_claim(uuid,uuid,uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.claim_financing_offer(uuid,uuid,uuid,uuid,text,numeric,numeric,boolean) to service_role;
grant execute on function public.resolve_financing_claim(uuid,uuid,uuid,uuid,text,uuid) to service_role;
