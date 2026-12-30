-- D2. Run as a complete script. Only counts, never names, document IDs or receipt contents.
-- The optional independent list defaults to empty. Bind $1 instead of '[]'::jsonb
-- when separately verified authority decisions are available. See annual-history.md.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '10s';
SET LOCAL lock_timeout = '500ms';
WITH
receipts AS (
  SELECT DISTINCT company_id, fiscal_period_id, idnummer, decision
  FROM jsonb_to_recordset('[]'::jsonb)
    AS r(company_id uuid, fiscal_period_id uuid, environment text, idnummer text, decision text)
  WHERE environment = 'prod'
),
attempts AS (
  SELECT id, company_id, fiscal_period_id, nullif(btrim(idnummer),'') AS idnummer,
    status, registered_at, coalesce(archived_document_id,dokument_id) AS document_id, payload_hash,
    count(*) OVER (PARTITION BY company_id, nullif(btrim(idnummer),'')) AS candidates
  FROM public.arsredovisning_submissions
  WHERE environment='prod' AND handling_typ IN ('arsredovisning','arsredovisning_komplett')
),
decisions_by_case AS (
  SELECT company_id, fiscal_period_id, idnummer, count(*) AS decisions, min(decision) AS decision
  FROM receipts GROUP BY company_id, fiscal_period_id, idnummer
),
artifacts AS (
  SELECT company_id, fiscal_period_id, ixbrl_document_id, ixbrl_sha256, count(*) AS versions
  FROM public.annual_report_versions GROUP BY company_id, fiscal_period_id, ixbrl_document_id, ixbrl_sha256
),
terminal AS (
  SELECT a.*, coalesce(r.decisions,0) AS decisions, r.decision=a.status AS agrees,
    coalesce(v.versions,0) AS versions
  FROM attempts a
  LEFT JOIN decisions_by_case r ON r.company_id=a.company_id
    AND r.fiscal_period_id=a.fiscal_period_id AND r.idnummer=a.idnummer
  LEFT JOIN artifacts v ON v.company_id=a.company_id AND v.fiscal_period_id=a.fiscal_period_id
    AND v.ixbrl_document_id=a.document_id AND v.ixbrl_sha256=a.payload_hash
  WHERE a.status IN ('avslutad','registrerad')
),
versions AS (
  SELECT v.id, v.company_id, v.fiscal_period_id, v.status, v.registered_at,
    p.current_version_id=v.id AS current_version, p.status AS project_status,
    EXISTS (
      SELECT 1 FROM terminal t WHERE t.company_id=v.company_id AND t.fiscal_period_id=v.fiscal_period_id
        AND t.document_id=v.ixbrl_document_id AND t.payload_hash=v.ixbrl_sha256
        AND t.status='registrerad' AND t.registered_at IS NOT NULL
        AND t.idnummer IS NOT NULL AND t.candidates=1 AND t.versions=1
    ) AS local_registration
  FROM public.annual_report_versions v
  LEFT JOIN public.annual_report_projects p ON p.id=v.project_id AND p.company_id=v.company_id
    AND p.fiscal_period_id=v.fiscal_period_id
),
findings AS (
  SELECT 'submission' AS unit, issue
  FROM terminal t CROSS JOIN LATERAL (VALUES
    ('missing_number', t.idnummer IS NULL),
    ('ambiguous_number', t.idnummer IS NOT NULL AND t.candidates>1),
    ('unmatched_artifact', t.versions<>1),
    ('decision_time_conflict', (t.status='registrerad')<>(t.registered_at IS NOT NULL)),
    ('no_independent_receipt', t.decisions=0),
    ('contradictory_receipts', t.decisions>1),
    ('decision_disagrees', t.decisions=1 AND t.agrees IS NOT TRUE),
    ('independently_matched', t.decisions=1 AND t.agrees AND t.versions=1 AND t.candidates=1
       AND (t.status='registrerad')=(t.registered_at IS NOT NULL))
  ) AS flags(issue, present) WHERE present
  UNION ALL
  SELECT 'version', issue FROM versions v CROSS JOIN LATERAL (VALUES
    ('registered_without_local_receipt', (v.status='registered' OR v.registered_at IS NOT NULL)
       AND NOT v.local_registration),
    ('local_receipt_without_registration', v.local_registration AND (v.status<>'registered' OR v.registered_at IS NULL)),
    ('version_time_conflict', (v.status='registered')<>(v.registered_at IS NOT NULL)),
    ('project_status_conflict', v.current_version AND (v.project_status='registered')<>(v.status='registered'))
  ) AS flags(issue, present) WHERE present
  UNION ALL
  SELECT 'project', 'registered_without_version' FROM public.annual_report_projects p
  WHERE p.status='registered' AND NOT EXISTS (
    SELECT 1 FROM versions v WHERE v.current_version AND v.id=p.current_version_id
      AND v.company_id=p.company_id AND v.fiscal_period_id=p.fiscal_period_id
  )
  UNION ALL
  -- Check original event evidence even after another attempt succeeds.
  SELECT 'event', CASE WHEN e.event_type='annual_report_registered'
    THEN 'unsupported_registration_event' ELSE 'unsupported_filing_event' END
  FROM public.annual_report_audit_events e
  WHERE e.event_type IN ('annual_report_registered','annual_report_filed')
    AND NOT EXISTS (
      SELECT 1 FROM attempts a JOIN public.annual_report_versions v
        ON v.id=e.report_version_id AND v.project_id=e.project_id
        AND v.company_id=a.company_id AND v.fiscal_period_id=a.fiscal_period_id
        AND v.ixbrl_document_id=a.document_id AND v.ixbrl_sha256=a.payload_hash
      WHERE a.company_id=e.company_id AND a.fiscal_period_id=e.fiscal_period_id
        AND a.id::text=e.new_value->>'submission_id'
        AND a.idnummer IS NOT NULL AND a.candidates=1
        AND CASE WHEN e.event_type='annual_report_registered'
          THEN e.new_value->>'submission_status'='registrerad' AND a.status='registrerad'
          ELSE e.new_value->>'submission_status' IN ('inkommen','forelagd','komplettering','registrerad')
        END
    )
  UNION ALL
  SELECT 'receipt', 'unmatched_receipt' FROM receipts r
  WHERE NOT EXISTS (SELECT 1 FROM terminal t WHERE t.company_id=r.company_id
    AND t.fiscal_period_id=r.fiscal_period_id AND t.idnummer=r.idnummer)
)
SELECT current_setting('transaction_read_only') AS read_only,
  (SELECT count(*) FROM terminal WHERE status='avslutad') AS closed,
  (SELECT count(*) FROM terminal WHERE status='registrerad') AS registered,
  (SELECT count(*) FROM receipts) AS independent_decisions,
  coalesce((SELECT jsonb_object_agg(unit||'.'||issue,n)
    FROM (SELECT unit,issue,count(*) AS n FROM findings GROUP BY unit,issue) stats),'{}'::jsonb) AS counts;
ROLLBACK;
