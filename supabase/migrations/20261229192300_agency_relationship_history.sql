-- A new mandate requires its own consent row. Historical decisions remain intact.
CREATE UNIQUE INDEX IF NOT EXISTS agency_clients_current_key
  ON public.agency_clients (agency_id, company_id) WHERE status <> 'ended';
ALTER TABLE public.agency_clients DROP CONSTRAINT IF EXISTS agency_clients_agency_id_company_id_key;
