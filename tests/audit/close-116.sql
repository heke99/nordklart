-- Å2. One read-only statement. The two fixed rows contain counts only.
-- Identify the failure *logger* from 20260720130000 or 20260731120000.
-- This does not identify the executor. A single time-window match, even with
-- matching adjustment history, does not prove which preview was submitted.
WITH kinds(kind) AS (VALUES ('readiness'), ('digest')),
runs AS (
  SELECT id, company_id, fiscal_period_id, started_at, created_by, error_code,
    CASE WHEN error_code='YE_NOT_READY' THEN 'readiness' ELSE 'digest' END AS kind
  FROM public.year_end_runs
  WHERE error_code='YE_NOT_READY'
     OR (error_code='YE_UNKNOWN' AND technical_error LIKE '%digest(bytea, unknown)%')
), signatures AS (
  SELECT r.id,
    bool_or(a.action::text='INSERT' AND a.description='Recorded failed year-end run'
      AND a.new_state ? 'idempotency_key' AND a.new_state ? 'current_step') AS older,
    bool_or(a.action::text='INTEGRITY_FAILURE' AND a.description='Recorded failed year-end execution'
      AND a.new_state ? 'retryable') AS repaired
  FROM runs r JOIN public.audit_log a ON a.company_id=r.company_id
    AND a.table_name='year_end_runs' AND a.record_id::text=r.id::text
    AND a.new_state->>'fiscal_period_id'=r.fiscal_period_id::text
    AND a.new_state->>'error_code'=r.error_code
  GROUP BY r.id
), candidates AS (
  SELECT r.id AS run_id, p.id, p.generated_by, p.generated_at, p.readiness_hash,
    p.adjustment_hash, count(*) OVER (PARTITION BY r.id) AS matches
  FROM runs r JOIN public.year_end_previews p ON p.company_id=r.company_id
    AND p.fiscal_period_id=r.fiscal_period_id
    AND p.generated_at<=r.started_at AND p.expires_at>r.started_at
), preview AS (
  SELECT p.*,
    (SELECT bool_and(coalesce(a.new_state->>'status'='active',false))
     FROM public.audit_log a WHERE a.company_id=r.company_id
       AND a.table_name='year_end_previews' AND a.record_id::text=p.id::text
       AND a.created_at<=r.started_at) AS active_history,
    EXISTS (SELECT 1 FROM public.year_end_runs c WHERE c.company_id=r.company_id
      AND c.fiscal_period_id=r.fiscal_period_id AND c.started_at>r.started_at
      AND c.status='closed' AND c.preview_id=p.id) AS later_closed
  FROM candidates p JOIN runs r ON r.id=p.run_id WHERE p.matches=1
), events AS (
  SELECT r.id, a.record_id, a.created_at, a.new_state AS s,
    max(a.created_at) OVER (PARTITION BY r.id,a.record_id) AS latest
  FROM runs r JOIN public.audit_log a ON a.company_id=r.company_id
    AND a.table_name='year_end_staged_adjustments' AND a.created_at<=r.started_at
    AND coalesce(a.new_state,a.old_state)->>'fiscal_period_id'=r.fiscal_period_id::text
), last_events AS (
  SELECT *, count(*) OVER (PARTITION BY id,record_id) AS ties
  FROM events WHERE created_at=latest
), snapshot AS (
  -- Replay __year_end_adjustment_hash (20260730170000) from the audit trail.
  -- Require an unambiguous last event for every row and a nonempty snapshot.
  SELECT id, md5(string_agg(
    concat_ws(':', s->>'id', s->>'version', s->>'stable_key', s->>'entry_date',
      coalesce(s->>'reversal_date',''), (s->'journal_lines')::text, s->>'ruleset_version'),
    '|' ORDER BY s->>'adjustment_group', s->>'stable_key', s->>'id'
  ) FILTER (WHERE s->>'status' IN ('approved','included_in_preview'))) AS adjustment_hash
  FROM last_events GROUP BY id HAVING bool_and(ties=1)
)
SELECT k.kind, count(r.id) AS stops,
  count(*) FILTER (WHERE l.older) AS older_logger,
  count(*) FILTER (WHERE l.repaired) AS repaired_logger,
  count(p.id) AS unique_window,
  count(*) FILTER (WHERE p.active_history) AS active_audit,
  count(*) FILTER (WHERE p.generated_by=r.created_by) AS same_actor,
  count(*) FILTER (WHERE p.readiness_hash=md5('ready')) AS ready_when_generated,
  count(*) FILTER (WHERE p.adjustment_hash=s.adjustment_hash) AS matched_nonempty_adjustments,
  count(*) FILTER (WHERE p.later_closed) AS same_preview_later_closed
FROM kinds k LEFT JOIN runs r ON r.kind=k.kind
LEFT JOIN signatures l ON l.id=r.id
LEFT JOIN preview p ON p.run_id=r.id
LEFT JOIN snapshot s ON s.id=r.id
GROUP BY k.kind ORDER BY k.kind;
