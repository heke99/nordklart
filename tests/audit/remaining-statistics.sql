-- Read-only follow-up on Nordklart. Aggregate counters only.
-- Reading query statistics may itself write temporary blocks.
BEGIN READ ONLY;
SET LOCAL statement_timeout='5s';
SELECT CASE WHEN query LIKE '%AS proc_blocks%' AND query LIKE '%AS proc_calls%' THEN 'audit'
 WHEN query ILIKE '%pg_stat_statements%' THEN 'statistics'
 WHEN queryid IN (-3076875962393720596,4566076159892086781) THEN 'catalog'
 ELSE 'other' END category, count(*) writers, sum(temp_blks_written) blocks, sum(calls) calls
 FROM extensions.pg_stat_statements
 WHERE dbid = (SELECT oid FROM pg_database WHERE datname=current_database()) AND temp_blks_written>0
 GROUP BY 1 ORDER BY 1;

SELECT version,estimated_tokens,updated_at, (SELECT count(*) FROM public.nordklart_schema_migrations WHERE version LIKE '20260925142001%') newer_count,(SELECT applied_at FROM public.nordklart_schema_migrations WHERE version LIKE '20260925131001%') older_at, (SELECT max(applied_at) FROM public.nordklart_schema_migrations) last_recorded FROM public.agent_atom_registry WHERE id='horizontal/swedish-e-invoicing/swedish-cius-and-specifics';

SELECT date_trunc('minute',updated_at) AS minute, count(*) rows, count(distinct updated_at) stamps FROM public.agent_atom_registry WHERE updated_at >= '2026-09-28 13:30:00+00' and updated_at < '2026-09-28 13:40:00+00' GROUP BY 1 ORDER BY 1;
COMMIT;
