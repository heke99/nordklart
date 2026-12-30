-- SHA256 of the UTF-8 bytes between the function body delimiters in the named SQL files.
WITH expected(stamp,name,digest) AS (VALUES
('20260720130000','post_currency_revaluation','9e4ffff4290b9c3166f7ef28d033a12b0c40d6321c41ff8b789fbcce213921dd'),
('20260720130000','register_year_end_fx_rate_snapshots','2885c8951ae973645b764ab9f602697cc3f06d0ab8bc791f8a8665144c870130'),
('20260731120000','record_year_end_failure','945aedde98871d27afb5c6d8d6bde5cdd8c13c73184ba86c5a1dccc91c35b0ba'),
('20260731120000','execute_year_end_closing','0b0d50d616b38516b287a66e8d5c60af4ea1697fed2575de63b867b84c3f1b7b'),
('20260730213000','__ye_post_entry','c71e328101f00a40c778dbe3ed149d82688e63ae1c9b9a69b373babe7896e661'),
('20260730213000','process_due_year_end_reversals','3010b61e24ad618319da09fd47186dd326b87a499d2e07f177b10af8b82f3c29'))
SELECT e.stamp,e.name,count(p.oid) AS functions,
 count(*) FILTER(WHERE encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=e.digest) AS body_matches,
 count(*) FILTER(WHERE 'search_path=public, extensions, pg_temp'=ANY(p.proconfig)) AS repaired_path
FROM expected e LEFT JOIN pg_proc p ON p.pronamespace='public'::regnamespace AND p.proname=e.name
GROUP BY e.stamp,e.name ORDER BY 1,2;
