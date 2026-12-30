-- Relative XID allocation of current tuple versions only, not commit order.
-- Ignore transaction ages after freeze, restore, wraparound or a later rewrite.
WITH runs AS (
  SELECT age(xmin) AS xid_age,
    CASE WHEN error_code='YE_NOT_READY' THEN 'readiness'
         WHEN technical_error ILIKE '%digest%does not exist%' THEN 'digest'
         WHEN status='closed' THEN 'closed' END AS label,
    CASE WHEN idempotency_key='close:'||fiscal_period_id::text THEN 'period'
         WHEN left(idempotency_key,3)='ye_' THEN 'keyed' END AS key_kind
  FROM public.year_end_runs
), ledger AS (
  SELECT age(xmin) xid_age,left(version,14) stamp,source,applied_at FROM public.nordklart_schema_migrations
), marks AS (
  SELECT 'close' area,label,key_kind,xid_age FROM runs WHERE label IS NOT NULL
  UNION ALL SELECT 'close',proname,NULL,age(xmin) FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname IN
      ('__ye_post_entry','process_due_year_end_reversals','create_year_end_preview',
       'stage_year_end_adjustments','record_year_end_failure','execute_year_end_closing',
       'post_currency_revaluation','register_year_end_fx_rate_snapshots','year_end_db_blockers')
  UNION ALL SELECT 'close','reconciled',NULL,xid_age FROM ledger WHERE source='content-verified-reconciliation'
  UNION ALL SELECT 'registry',stamp,NULL,xid_age FROM ledger
    WHERE stamp BETWEEN '20260925131001' AND '20261001100000'
  UNION ALL SELECT 'registry',CASE WHEN id='horizontal/swedish-e-invoicing/swedish-cius-and-specifics'
    THEN 'reference' ELSE 'other' END,NULL,age(xmin) FROM public.agent_atom_registry
), anchors AS (
  SELECT area,min(xid_age) AS origin FROM marks
  WHERE label IN ('readiness','20260925131001') GROUP BY area HAVING count(*)=1
)
SELECT area,label,key_kind,origin-xid_age AS relative_xid,count(*) AS records
FROM marks JOIN anchors USING(area) GROUP BY 1,2,3,4 ORDER BY 1,4,2;
