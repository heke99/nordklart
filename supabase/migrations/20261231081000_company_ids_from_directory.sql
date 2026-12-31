-- The directory resolves active direct, agency and non-revoked platform
-- memberships as a set and excludes archived companies. Use its readable
-- rows so repeated register queries do not resolve each company separately.
-- Keep this function's signature, caller identity and grants unchanged.
-- pg-test: tests/pg/accessible-company-list.pg.test.ts
CREATE OR REPLACE FUNCTION public.user_company_ids()
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a.company_id
  FROM public.list_accessible_companies() AS a
  WHERE a.can_read AND a.archived_at IS NULL;
$$;
