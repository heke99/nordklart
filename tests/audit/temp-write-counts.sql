-- R5. Take two snapshots under comparable activity and compare only
-- counters with unchanged reset times. IDs are local to the observed DB.
-- false omits statement texts. Reading statistics can itself use temp space.
WITH counters AS (
  SELECT count(*) writers, sum(temp_blks_written) AS blocks,
    sum(temp_blks_written) FILTER (WHERE queryid IN (-3076875962393720596,4566076159892086781)) AS proc_blocks,
    sum(calls) FILTER (WHERE queryid IN (-3076875962393720596,4566076159892086781)) AS proc_calls
  FROM extensions.pg_stat_statements(false)
  WHERE dbid = (SELECT oid FROM pg_database WHERE datname=current_database()) AND temp_blks_written>0
)
SELECT statement_timestamp() ts, db.stats_reset db_reset, db.xact_commit, db.xact_rollback, db.temp_files, db.temp_bytes,
  current_setting('block_size')::int block_size, s.stats_reset statement_reset, s.dealloc evictions, counters.*
FROM pg_stat_database db CROSS JOIN extensions.pg_stat_statements_info s CROSS JOIN counters
WHERE datname=current_database();
