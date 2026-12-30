BEGIN;

-- Reserve before the network call. The payload-based uniqueness check starts
-- at uploaded and alone cannot arbitrate concurrent preparations of two files.
-- No automatic winner can be selected for conflicting historical receipts.
LOCK TABLE public.arsredovisning_submissions IN SHARE MODE;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM public.arsredovisning_submissions
     WHERE status IN ('uploaded', 'inkommen', 'forelagd', 'komplettering')
        OR (status = 'kontrollerad' AND archived_document_id IS NOT NULL)
     GROUP BY company_id, fiscal_period_id, environment
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'ANNUAL_REPORT_RESERVATION_CONFLICT',
      HINT = 'Reconcile existing active receipts by company, fiscal period and environment before migration.';
  END IF;
END;
$$;

CREATE UNIQUE INDEX annual_submission_reservation
  ON public.arsredovisning_submissions (company_id, fiscal_period_id, environment)
  WHERE status IN ('uploaded', 'inkommen', 'forelagd', 'komplettering')
     OR (status = 'kontrollerad' AND archived_document_id IS NOT NULL);

COMMIT;
