alter table public.company_settings add column vat_base_over_40m boolean not null default false;

-- A refresh is one transaction under the caller's existing RLS policies.
create function public.refresh_tax_deadlines(p_company_id uuid, p_years int[], p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid;
  inserted_count int := 0;
  deleted_count int;
  today date := (now() at time zone 'Europe/Stockholm')::date;
  r record;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Missing deadlines';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('deadlines:' || p_company_id, 0));
  select coalesce(auth.uid(), s.user_id, c.created_by) into strict owner_id
    from public.company_settings s join public.companies c on c.id=s.company_id where s.company_id = p_company_id;

  delete from public.deadlines d
    where d.company_id = p_company_id and d.source = 'system' and d.deadline_type = 'tax'
      and not d.is_completed and d.status in ('upcoming','action_needed')
      and d.due_date >= today and extract(year from d.due_date)::int = any(p_years)
      and not exists (select 1 from jsonb_array_elements(p_rows) x
        where x->>'tax_period' = d.tax_period and x->>'tax_deadline_type' = d.tax_deadline_type);
  get diagnostics deleted_count = row_count;

  for r in select * from jsonb_to_recordset(p_rows) as t(title text,due_date date,
    priority text,status text,tax_deadline_type text,tax_period text,linked_report_type text,
    linked_report_period jsonb,reminder_offsets int[])
  loop
    if r.tax_period is null or r.tax_deadline_type is null or r.due_date is null
       or not (extract(year from r.due_date)::int = any(p_years))
       or r.status not in ('action_needed','upcoming') then
      raise exception 'Invalid deadline';
    end if;
    if r.due_date < today then continue; end if;
    update public.deadlines d set due_date=r.due_date, title=r.title, status=r.status,
      priority=r.priority,linked_report_type=r.linked_report_type,linked_report_period=r.linked_report_period
      where d.company_id=p_company_id and d.source='system' and d.deadline_type='tax'
        and d.tax_deadline_type=r.tax_deadline_type and d.tax_period=r.tax_period
        and not d.is_completed and d.status in ('upcoming','action_needed') and d.due_date >= today;
    if not found and not exists (select 1 from public.deadlines d where d.company_id=p_company_id
        and d.source='system' and d.deadline_type='tax'
        and d.tax_deadline_type=r.tax_deadline_type and d.tax_period=r.tax_period) then
      insert into public.deadlines(company_id,user_id,title,due_date,deadline_type,priority,
        is_completed,source,status,tax_deadline_type,tax_period,linked_report_type,
        linked_report_period,reminder_offsets,is_auto_generated)
      values (p_company_id,owner_id,r.title,r.due_date,'tax',r.priority,false,'system',
        r.status,r.tax_deadline_type,r.tax_period,r.linked_report_type,r.linked_report_period,r.reminder_offsets,true);
      inserted_count := inserted_count + 1;
    end if;
  end loop;
  -- Receipts can predate the first calendar refresh.
  update public.deadlines d set status='confirmed',is_completed=true,completed_at=a.submitted_at
    from public.agi_declarations a
    where d.company_id=p_company_id and d.source='system' and d.tax_deadline_type='arbetsgivardeklaration'
      and not d.is_completed and a.company_id=d.company_id
      and d.tax_period=a.period_year::text || '-' || lpad(a.period_month::text,2,'0')
      and a.status in ('submitted','accepted') and nullif(a.kvittensnummer,'') is not null
      and a.submitted_at is not null;
  return jsonb_build_object('created',inserted_count,'deleted',deleted_count);
end $$;
revoke all on function public.refresh_tax_deadlines(uuid,int[],jsonb) from public,anon;
grant execute on function public.refresh_tax_deadlines(uuid,int[],jsonb) to authenticated, service_role;

-- Corrections replace the current report for the period. Retain the previous
-- XML and acknowledgement, and never reuse a receipt for a later version.
alter table public.agi_declarations add column prior_versions jsonb not null default '[]'::jsonb;
create function public.agi_version_and_receipt() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.prior_versions := old.prior_versions;
  if new.salary_run_id is distinct from old.salary_run_id then
    if not exists (select 1 from public.salary_runs s where s.id=new.salary_run_id
      and s.company_id=old.company_id and s.corrects_run_id=old.salary_run_id) then
      raise exception 'Another salary run already owns this payment period';
    end if;
    new.prior_versions := old.prior_versions || jsonb_build_array(to_jsonb(old) - 'prior_versions');
    new.kvittensnummer := null;
    new.submitted_at := null;
    new.submitted_by := null;
    new.response_data := null;
    new.status := 'generated';
    new.tax_payment_file_generated_at := null;
    new.tax_payment_file_format := null;
  elsif old.status in ('submitted','accepted','pending_signature') and new.xml_content is distinct from old.xml_content then
    raise exception 'Cannot replace signed or pending XML without a correction run';
  end if;
  if old.tax_paid_at is not null then new.tax_paid_at := old.tax_paid_at; end if;
  if new.status in ('submitted','accepted') and nullif(new.kvittensnummer,'') is not null
    and new.submitted_at is not null and new.kvittensnummer is distinct from old.kvittensnummer then
    if old.status <> 'pending_signature' or exists (select 1 from jsonb_array_elements(old.prior_versions) v
       where v->>'kvittensnummer' = new.kvittensnummer) then
      raise exception 'Receipt does not match pending AGI';
    end if;
    update public.salary_runs set agi_submitted_at=new.submitted_at
      where company_id=new.company_id and id=new.salary_run_id;
    if not found then raise exception 'AGI salary run missing'; end if;
    perform pg_advisory_xact_lock(hashtextextended('deadlines:' || new.company_id, 0));
    update public.deadlines d set status='confirmed',is_completed=true,completed_at=new.submitted_at
      where d.company_id=new.company_id and d.source='system' and d.tax_deadline_type='arbetsgivardeklaration'
        and d.tax_period=new.period_year::text || '-' || lpad(new.period_month::text,2,'0')
        and not d.is_completed;
    if not found and not exists(select 1 from public.deadlines d where d.company_id=new.company_id
        and d.source='system' and d.tax_deadline_type='arbetsgivardeklaration'
        and d.tax_period=new.period_year::text || '-' || lpad(new.period_month::text,2,'0') and d.is_completed) then
      raise warning 'No system AGI deadline for this period';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.agi_version_and_receipt() from public,anon,authenticated;
create trigger agi_version_and_receipt before update on public.agi_declarations
for each row execute function public.agi_version_and_receipt();
