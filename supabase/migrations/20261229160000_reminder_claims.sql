-- A company-wide preference alone is not evidence that the charge was
-- agreed when this debt arose (1981:739, 2 §). No implicit retroactive fee.
alter table public.invoices add column reminder_fee_agreed boolean not null default false;
alter table public.invoice_reminders add column principal_amount numeric(14,2);

create function public.check_reminder_claim() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare inv public.invoices%rowtype;
begin
  if new.send_status <> 'pending' then return new; end if;
  select * into inv from public.invoices where company_id=new.company_id and id=new.invoice_id for update;
  if not found or inv.status not in ('sent','overdue','partially_paid') or inv.credited_invoice_id is not null
      or inv.remaining_amount <= 0 or new.principal_amount is distinct from inv.remaining_amount
      or inv.due_date >= current_date then
    raise exception 'Reminder no longer applicable';
  end if;
  if exists(select from public.invoice_reminders r where r.invoice_id=inv.id and r.company_id=inv.company_id
      and (r.send_status='pending' or (r.send_status='sent' and
        (r.reminder_level >= new.reminder_level or r.response_type is not null or
         (r.reminder_fee > 0 and new.reminder_fee > 0))))) then
    raise exception 'Reminder already claimed' using errcode='23505';
  end if;
  if new.reminder_fee > 0 and (not inv.reminder_fee_agreed or inv.currency <> 'SEK' or new.reminder_fee > 60
      or exists(select from public.journal_entries where company_id=inv.company_id and source_type='reminder_fee'
        and source_id=inv.id and status='posted')) then
    raise exception 'Reminder fee not applicable';
  end if;
  return new;
end $$;
create trigger check_reminder_claim before insert on public.invoice_reminders
for each row execute function public.check_reminder_claim();

create function public.answer_invoice_reminder(p_token text, p_action text) returns text
language plpgsql security invoker set search_path = '' as $$
declare r public.invoice_reminders%rowtype; inv public.invoices%rowtype;
begin
  if p_action is null or p_action not in ('disputed','marked_paid') then raise exception 'Invalid action'; end if;
  select * into r from public.invoice_reminders where action_token=p_token and send_status='sent';
  if not found then return 'missing'; end if;
  if coalesce(r.sent_at,r.created_at) < now()-interval '90 days' then return 'expired'; end if;
  select * into inv from public.invoices where id=r.invoice_id and company_id=r.company_id for update;
  if not found then return 'missing'; end if;
  if exists(select from public.invoice_reminders where company_id=inv.company_id and invoice_id=inv.id
      and (action_token_used or response_type is not null)) then return 'used'; end if;
  if inv.status not in ('sent','overdue','partially_paid','collection_ready') or inv.remaining_amount <= 0
    then return 'closed'; end if;

  update public.invoice_reminders set response_type=p_action, response_at=now(), action_token_used=true
    where id=r.id and company_id=inv.company_id and invoice_id=inv.id and action_token=p_token
      and action_token_used is not true and send_status='sent';
  if not found then return 'used'; end if;
  -- A reported payment is a message only. Only a verified payment can book a receipt.
  if p_action='disputed' then
    update public.invoices set status='disputed', disputed_at=now(),
      dispute_reason='Kunden invände via påminnelselänk', payment_resolution_status='has_difference'
      where id=inv.id and company_id=inv.company_id;
    insert into public.invoice_payment_adjustments(user_id,company_id,invoice_id,adjustment_type,
      amount,currency,status,notes)
      values(inv.user_id,inv.company_id,inv.id,'dispute',0,inv.currency,'open','Kunden invände via påminnelselänk.');
  end if;
  return 'saved';
end $$;
revoke all on function public.check_reminder_claim() from public,anon,authenticated;
revoke all on function public.answer_invoice_reminder(text,text) from public,anon,authenticated;
grant execute on function public.answer_invoice_reminder(text,text) to service_role;
