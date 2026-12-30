-- A refresh is one transaction under the caller's existing RLS policies.
create or replace function public.refresh_tax_deadlines(p_company_id uuid, p_years int[], p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid;
  inserted_count int := 0;
  deleted_count int;
  today date := (now() at time zone 'Europe/Stockholm')::date;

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

  -- Keep the number of queries (especially RLS evaluations of the
  -- caller's company set) constant as the calendar grows.
  if exists (
    select 1 from jsonb_to_recordset(p_rows) as t(tax_period text,tax_deadline_type text,due_date date,status text)
    where t.tax_period is null or t.tax_deadline_type is null or t.due_date is null
       or not (extract(year from t.due_date)::int = any(p_years))
       or t.status not in ('action_needed','upcoming')
  ) or exists (
    select 1 from jsonb_array_elements(p_rows) x
      group by x->>'tax_period',x->>'tax_deadline_type' having count(*)>1
  ) then raise exception 'Invalid or duplicate deadline'; end if;

  with planned as materialized (
    select * from jsonb_to_recordset(p_rows) as t(title text,due_date date,
      priority text,status text,tax_deadline_type text,tax_period text,linked_report_type text,
      linked_report_period jsonb,reminder_offsets int[])
    where t.due_date >= today
  ), revised as (
    update public.deadlines d set due_date=r.due_date, title=r.title, status=r.status,
      priority=r.priority,linked_report_type=r.linked_report_type,linked_report_period=r.linked_report_period
      from planned r
      where d.company_id=p_company_id and d.source='system' and d.deadline_type='tax'
        and d.tax_deadline_type=r.tax_deadline_type and d.tax_period=r.tax_period
        and not d.is_completed and d.status in ('upcoming','action_needed') and d.due_date >= today
        and (d.due_date,d.title,d.status,d.priority,d.linked_report_type,d.linked_report_period)
            is distinct from (r.due_date,r.title,r.status,r.priority,r.linked_report_type,r.linked_report_period)
  )
  insert into public.deadlines(company_id,user_id,title,due_date,deadline_type,priority,
    is_completed,source,status,tax_deadline_type,tax_period,linked_report_type,
    linked_report_period,reminder_offsets,is_auto_generated)
  select p_company_id,owner_id,r.title,r.due_date,'tax',r.priority,false,'system',
    r.status,r.tax_deadline_type,r.tax_period,r.linked_report_type,r.linked_report_period,r.reminder_offsets,true
  from planned r where not exists (
    select 1 from public.deadlines d where d.company_id=p_company_id
      and d.source='system' and d.deadline_type='tax'
      and d.tax_deadline_type=r.tax_deadline_type and d.tax_period=r.tax_period
  );
  get diagnostics inserted_count = row_count;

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
