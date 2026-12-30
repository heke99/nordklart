-- R5. Compare the database total without scanning pg_stat_statements or
-- grouping query text. No inference about individual queries from this view.
SELECT statement_timestamp() ts, stats_reset db_reset, xact_commit, xact_rollback,
  temp_files, temp_bytes
FROM pg_stat_database WHERE datname=current_database();
