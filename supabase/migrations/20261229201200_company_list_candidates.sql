-- Avoid invoking the per-company predicate on unrelated companies during
-- payroll and reporting. Membership is only a candidate, never a grant.
-- Keep this candidate set in sync with user_can_access_company_v2.
BEGIN;
CREATE OR REPLACE FUNCTION public.user_company_ids()
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  WITH candidates AS MATERIALIZED (
    SELECT cm.company_id
      FROM public.company_members cm
     WHERE cm.user_id = (SELECT auth.uid())
    UNION
    SELECT ac.company_id
      FROM public.agency_members am
      JOIN public.agency_clients ac ON ac.agency_id = am.agency_id
     WHERE am.user_id = (SELECT auth.uid())
    UNION
    SELECT c.id
      FROM public.companies c
     WHERE (SELECT public.is_platform_admin())
  )
  SELECT c.id
    FROM candidates k
    JOIN public.companies c ON c.id = k.company_id
   WHERE c.archived_at IS NULL
     AND public.user_can_access_company_v2(k.company_id);
$$;
COMMIT;
