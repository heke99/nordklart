begin;
alter table public.notification_log
  drop constraint notification_log_notification_type_check,
  drop constraint notification_log_delivery_status_check,
  add constraint notification_log_notification_type_check check (notification_type in (
    'tax_deadline', 'invoice_due', 'invoice_overdue', 'period_locked', 'period_year_closed',
    'invoice_sent', 'receipt_extracted', 'receipt_matched', 'missing_underlag'
  )),
  add constraint notification_log_delivery_status_check check (
    delivery_status in ('sent', 'delivered', 'failed') or
    (notification_type = 'missing_underlag' and delivery_status = 'pending')
  );

-- One attempt per user and local week. A stalled or unconfirmed push must
-- not cause an automatic repeat. sent_at is the start of the attempt.
create unique index notification_log_missing_underlag_week
  on public.notification_log (user_id, date_trunc('week', sent_at at time zone 'Europe/Stockholm'))
  where notification_type = 'missing_underlag';

-- Count before PostgREST pagination. The same source list is used by
-- NEEDS_DOC_SOURCE_TYPES in lib/worklist/categories.ts.
create view public.missing_underlag_reminders with (security_invoker = true) as
select j.user_id, count(*) as missing_count
from public.journal_entries j
where j.status = 'posted'
  and j.source_type in ('manual', 'bank_transaction', 'supplier_invoice_registered',
    'supplier_invoice_paid', 'supplier_invoice_cash_payment', 'import')
  and exists (select 1 from public.company_members m
    where m.company_id = j.company_id and m.user_id = j.user_id and m.status = 'active')
  and not exists (select 1 from public.document_attachments d
    where d.company_id = j.company_id and d.journal_entry_id = j.id and d.is_current_version)
  and not exists (select 1 from public.journal_entry_no_doc_required e
    where e.company_id = j.company_id and e.journal_entry_id = j.id)
group by j.user_id;
revoke all on public.missing_underlag_reminders from public, anon, authenticated;
grant select on public.missing_underlag_reminders to service_role;
commit;
