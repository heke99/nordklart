-- Keep name resolution fixed for the internal set resolver as for both callers.
-- pg-test: tests/pg/advisor-hardening.pg.test.ts
ALTER FUNCTION public.resolve_company_access_for_user_set(uuid, uuid, boolean)
  SET search_path = pg_catalog, public, pg_temp;
