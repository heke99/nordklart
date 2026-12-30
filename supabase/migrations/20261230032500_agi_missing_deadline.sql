-- R2. Calendar refresh deliberately skips past dates. Ensure a missing system
-- deadline when the AGI is generated or a late receipt is processed, including
-- periods predating this migration. Never rewrite a period already on file.
-- pg-test: covered-by tests/pg/agi-deadlines.pg.test.ts
create function public.agi_ensure_deadline() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  period_key text := new.period_year::text || '-' || lpad(new.period_month::text, 2, '0');
  due date;
  large_employer boolean;
  confirmed_at timestamptz;
  y int;
  a int;
  b int;
  c int;
  h int;
  l int;
  easter date;
begin
  if new.salary_run_id is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('deadlines:' || new.company_id, 0));
  if exists (
    select 1 from public.deadlines d
    where d.company_id = new.company_id and d.source = 'system' and d.deadline_type = 'tax'
      and d.tax_deadline_type = 'arbetsgivardeklaration' and d.tax_period = period_key
  ) then return new; end if;

  -- Use the payment month, never the work month or date of signature.
  select s.vat_base_over_40m into strict large_employer
    from public.company_settings s where s.company_id = new.company_id;
  due := (make_date(new.period_year, new.period_month, 1) + interval '1 month')::date;
  -- Filing deadline, not the earlier tax payment date for large employers.
  -- Parity with lib/tax/agi-dates.ts is checked against the application calendar.
  due := due + case
    when large_employer then case when extract(month from due) = 12 then 26 else 25 end
    when extract(month from due) in (1, 8) then 16 else 11 end;

  -- Gregorian Easter (Meeus/Jones/Butcher). Of the Swedish weekday holidays
  -- only Good Friday, Easter Monday and Ascension can intersect the filing
  -- dates above (12, 17, 26, or 27 in December) or the following Monday.
  y := extract(year from due)::int;
  a := y % 19;
  b := y / 100;
  c := y % 100;
  h := (19*a + b - b/4 - (b - (b+8)/25 + 1)/3 + 15) % 30;
  l := (32 + 2*(b%4) + 2*(c/4) - h - c%4) % 7;
  easter := make_date(y, 3, 22) + h + l - 7*((a + 11*h + 22*l)/451);
  while extract(isodow from due) > 5 or due in (easter - 2, easter + 1, easter + 39)
  loop
    due := due + 1;
  end loop;

  -- Only a previously recorded receipt may restore a confirmed row here.
  -- The existing agi_version_and_receipt trigger validates a NEW receipt
  -- later in this same transaction and confirms the open row below.
  if tg_op = 'UPDATE' and old.status in ('submitted', 'accepted')
     and nullif(trim(old.kvittensnummer), '') is not null then
    confirmed_at := old.submitted_at;
  end if;
  insert into public.deadlines (
    company_id, user_id, title, due_date, deadline_type, priority, source,
    tax_deadline_type, tax_period, is_auto_generated, is_completed, status, completed_at, notes
  ) values (
    new.company_id, coalesce(auth.uid(), new.user_id), 'Arbetsgivardeklaration ' || period_key,
    due, 'tax', 'important', 'system', 'arbetsgivardeklaration', period_key, true,
    confirmed_at is not null,
    case when confirmed_at is not null then 'confirmed'
         when due < (now() at time zone 'Europe/Stockholm')::date then 'overdue'
         else 'in_progress' end,
    confirmed_at, 'Fristen har beräknats från AGI och företagets nuvarande omsättningsklass. Kontrollera vilken klass som gällde för perioden.'
  );
  return new;
end $$;

revoke all on function public.agi_ensure_deadline() from public, anon, authenticated;
-- PostgreSQL runs BEFORE triggers in name order: ensure the row before
-- agi_version_and_receipt records the signed declaration.
create trigger agi_ensure_deadline
  before insert or update of status, salary_run_id, kvittensnummer, submitted_at on public.agi_declarations
  for each row execute function public.agi_ensure_deadline();
