-- Select the registration batch containing the FX repair.
SELECT count(*) AS files, count(distinct xmin::text) AS transaction_versions,
 count(distinct applied_at) AS timestamps, min(applied_at) AS registered,
 count(*) FILTER(WHERE left(version,14) IN ('20260730110000','20260730135000',
 '20260730170000','20260730213000','20260731120000','20260731163000','20260731171000')) AS july_files,
 current_setting('track_commit_timestamp') AS commit_timestamps
FROM public.nordklart_schema_migrations
WHERE source='content-verified-reconciliation';
