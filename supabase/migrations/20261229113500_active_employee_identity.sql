-- Existing identities require a supervised, company-by-company reconciliation.
-- New writes set the reference together with the encrypted identity.
ALTER TABLE public.employees ADD COLUMN identity_reference text
  CHECK (identity_reference IS NULL OR identity_reference ~ '^[0-9a-f]{64}$');

CREATE UNIQUE INDEX employees_active_identity_reference
  ON public.employees (company_id, identity_reference)
  WHERE is_active AND identity_reference IS NOT NULL;

NOTIFY pgrst, 'reload schema';
