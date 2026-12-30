-- Read-only. Compare reset dates and dealloc before comparing counters.
-- The statistics query can itself generate temporary data. Do not poll.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '8s';
WITH observed AS (
 SELECT CASE WHEN query LIKE '%r5_group_snapshot%' THEN 'measurement'
 WHEN queryid IN (-3076875962393720596,4566076159892086781) THEN 'catalog_pair'
 WHEN query ILIKE '%pg_stat_statements%' THEN 'statistics'
 WHEN query ILIKE '%journal_entries%' THEN 'journals'
 WHEN query ILIKE '%supplier_invoices%' THEN 'suppliers'
 WHEN query ILIKE '%invoices%' THEN 'invoices' ELSE 'other' END category,
 calls,total_exec_time,temp_blks_written FROM extensions.pg_stat_statements
 WHERE dbid=(SELECT oid FROM pg_database WHERE datname=current_database()) AND toplevel
), r5_group_snapshot AS (
 SELECT category,count(*) n,sum(calls) calls,round(sum(total_exec_time)::numeric,2) ms,sum(temp_blks_written) blocks FROM observed GROUP BY category
)
SELECT statement_timestamp() ts, db.stats_reset db_reset, db.temp_files, db.temp_bytes, s.stats_reset statement_reset,s.dealloc, current_setting('block_size')::int block_size,
 (SELECT json_agg(t ORDER BY category) FROM r5_group_snapshot t) summary
FROM pg_stat_database db CROSS JOIN extensions.pg_stat_statements_info s WHERE datname=current_database();
COMMIT;
