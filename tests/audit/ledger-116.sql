-- Read-only. One row per migration. Match full filenames including legacy collisions.
SELECT version, checksum, source FROM public.nordklart_schema_migrations ORDER BY version;
