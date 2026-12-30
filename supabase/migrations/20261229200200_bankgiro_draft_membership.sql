-- This is intentionally a narrow SECURITY DEFINER write. Authenticated
-- callers must not gain general UPDATE access to provider-managed fields.
-- Claims establish tenant membership. The direct role and feature checks
-- below additionally restrict the operation to active owners/admins.
create or replace function public.resume_bankgiro_draft(
  p_company_id uuid, p_draft_id uuid, p_updated_at timestamptz, p_provider_id uuid,
  p_status text, p_expected_monthly_volume numeric, p_use_case text,
  p_beneficial_owners jsonb, p_company_questions jsonb, p_volume_answers jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  saved uuid;
begin
  perform public.assert_company_member_claims(p_company_id);
  if not exists (
    select 1 from public.company_members cm where cm.company_id=p_company_id
      and cm.user_id=auth.uid() and cm.role in ('owner','admin')
      and cm.status='active' and cm.revoked_at is null
    for share
  ) or not exists (
    select 1 from public.company_feature_access(p_company_id,'bankgiro.application') a where a.allowed
  ) then
    raise exception 'Bankgiro access required' using errcode='42501';
  end if;
  perform 1 from public.companies where id=p_company_id for update;
  if p_status is null or p_status not in ('draft','submitted') or p_expected_monthly_volume<0
    or jsonb_typeof(p_beneficial_owners) is distinct from 'array'
    or jsonb_typeof(p_company_questions) is distinct from 'object'
    or jsonb_typeof(p_volume_answers) is distinct from 'object'
    or not exists (select 1 from public.payment_providers where id=p_provider_id and status='active') then
    raise exception 'Invalid application' using errcode='22023';
  end if;
  if exists(select 1 from public.bankgiro_applications ba where ba.company_id=p_company_id
    and ba.status in ('submitted','needs_information','under_review','approved','provider_setup','active')) then
    raise exception 'Active application exists' using errcode='23505';
  end if;
  update public.bankgiro_applications ba set
    provider_id=p_provider_id,status=p_status, expected_monthly_volume=p_expected_monthly_volume, use_case=nullif(trim(p_use_case),''),
    beneficial_owners=case when jsonb_array_length(p_beneficial_owners)=0 then ba.beneficial_owners - 0
      else jsonb_set(ba.beneficial_owners,'{0}',coalesce(ba.beneficial_owners->0,'{}'::jsonb) || (p_beneficial_owners->0)) end,
    company_questions=ba.company_questions || p_company_questions, volume_answers=ba.volume_answers || p_volume_answers,
    submitted_at=case when p_status='submitted' then now() else null end, updated_at=clock_timestamp()
  where ba.id=p_draft_id and ba.company_id=p_company_id and ba.status='draft'
    and (ba.provider_id is null or ba.provider_id=p_provider_id)
    and ba.updated_at=p_updated_at
  returning ba.id into saved;
  if not found then raise exception 'Draft changed' using errcode='P0002'; end if;
  return saved;
end;
$$;
revoke all on function public.resume_bankgiro_draft(uuid,uuid,timestamptz,uuid,text,numeric,text,jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.resume_bankgiro_draft(uuid,uuid,timestamptz,uuid,text,numeric,text,jsonb,jsonb,jsonb) to authenticated;
