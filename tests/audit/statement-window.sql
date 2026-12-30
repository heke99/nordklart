-- R5. PostgreSQL 17 with pg_stat_statements in extensions.
-- psql -XAtq -v ON_ERROR_STOP=1 -f tests/audit/statement-window.sql > before.json
-- Repeat after load and a pause for backend statistics to flush.
-- No query texts are exported. The snapshot itself appears in the next sample.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '10s';
WITH r5_statement_window AS (
  SELECT queryid::text AS id, userid::text AS role_key, toplevel AS top,
         stats_since, calls, total_exec_time AS ms, rows,
         temp_blks_read AS reads, temp_blks_written AS writes,
         CASE
           WHEN query IS NULL OR query = '<insufficient privilege>' THEN 'unknown'
           WHEN query ILIKE '%r5_statement_window%' THEN 'measurement'
           WHEN query ILIKE ANY (ARRAY['%pg_stat_statements%', '%pg_stat_database%']) THEN 'statistics'
           WHEN query ~* '\m(from|join)\s+("?pg_catalog"?\s*\.|"?information_schema"?\s*\.|"?pg_proc"?(\s|$))' THEN 'catalog'
           WHEN query ILIKE '%list_accessible_companies%' THEN 'companies'
           WHEN query ILIKE '%resolve_company_access%' THEN 'company_access'
           WHEN query ILIKE '%compute_prior_opening_balances%' THEN 'opening'
           WHEN query ILIKE '%journal_entries%' THEN 'journals'
           WHEN query ILIKE '%journal_entry_lines%' THEN 'lines'
           WHEN query ILIKE '%supplier_invoices%' THEN 'supplier_invoices'
           WHEN query ILIKE '%invoices%' THEN 'invoices'
           ELSE 'other'
         END AS category
  FROM extensions.pg_stat_statements
  WHERE dbid = (SELECT oid FROM pg_database WHERE datname=current_database())
)
SELECT json_build_object(
  'ts',statement_timestamp(), 'database_oid',db.datid, 'port',current_setting('port'),
  'block_size',current_setting('block_size')::int, 'db_reset',db.stats_reset,
  'statement_reset',s.stats_reset, 'evictions',s.dealloc,
  'db_temp_files',db.temp_files, 'db_temp_bytes',db.temp_bytes,
  'statements',(SELECT json_agg(r ORDER BY id,role_key,top) FROM r5_statement_window r)
)
FROM pg_stat_database db CROSS JOIN extensions.pg_stat_statements_info s
WHERE db.datname=current_database();
COMMIT;
