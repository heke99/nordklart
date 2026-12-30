-- Each submitted form/field/source group replaces its own active rows.
-- Leave other fields intact. Serialise saves on the unique project row.
create or replace function public.save_tax_declaration(
  p_company_id uuid, p_period_id uuid, p_type text,
  p_adjustments jsonb, p_answers jsonb
) returns uuid
language plpgsql security invoker set search_path = public, pg_temp
as $$
declare
  actor uuid := auth.uid();
  project uuid;
begin
  if actor is null or not exists (
    select 1 from public.fiscal_periods where id = p_period_id and company_id = p_company_id
  ) then
    raise exception 'Missing actor or fiscal period';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_answers) a
    group by a->>'question_key' having count(*) > 1
  ) then
    raise exception 'Duplicate question key' using errcode = '22023';
  end if;

  insert into public.tax_declaration_projects
    (company_id, fiscal_period_id, declaration_type, status, last_generated_at, generated_by, created_by)
  values (p_company_id, p_period_id, p_type, 'needs_review', now(), actor, actor)
  on conflict (company_id, fiscal_period_id, declaration_type) do update
    set status = 'needs_review', readiness_score = 0, blockers = '[]', warnings = '[]',
        last_generated_at = now(), generated_by = actor, updated_at = now()
  returning id into project;

  update public.tax_declaration_adjustments t set deleted_at = now(), updated_at = now()
  where t.company_id = p_company_id and t.fiscal_period_id = p_period_id
    and t.declaration_type = p_type and t.deleted_at is null
    and exists (
      select 1 from jsonb_array_elements(p_adjustments) a
      where t.form = a->>'form' and t.field_code = a->>'field_code' and t.source = a->>'source'
    );

  insert into public.tax_declaration_adjustments
    (company_id, fiscal_period_id, tax_declaration_project_id, declaration_type,
     form, field_code, amount, description, source, confidence, requires_review,
     approved_by, approved_at, created_by)
  select p_company_id, p_period_id, project, p_type,
    a.form, a.field_code, a.amount, a.description, a.source, a.confidence, a.requires_review,
    case when a.approved then actor end, case when a.approved then now() end, actor
  from jsonb_to_recordset(p_adjustments) a(form text, field_code text, amount numeric,
    description text, source text, confidence numeric, requires_review boolean, approved boolean);

  insert into public.tax_declaration_questionnaire_answers
    (company_id, fiscal_period_id, tax_declaration_project_id, declaration_type,
     question_key, answer, requires_review, answered_by, answered_at)
  select p_company_id, p_period_id, project, p_type, a->>'question_key', a->'answer',
    (a->>'requires_review')::boolean, actor, now()
  from jsonb_array_elements(p_answers) a
  on conflict (company_id, fiscal_period_id, declaration_type, question_key) do update
    set answer = excluded.answer, requires_review = excluded.requires_review,
        reviewed_by = null, reviewed_at = null, answered_by = actor, answered_at = now(),
        tax_declaration_project_id = project, updated_at = now();

  return project;
end;
$$;
revoke all on function public.save_tax_declaration(uuid, uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.save_tax_declaration(uuid, uuid, text, jsonb, jsonb) to authenticated;
notify pgrst, 'reload schema';
