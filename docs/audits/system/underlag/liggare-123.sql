-- Skrivskyddad kontroll av Nordklarts register och Supabases körkvitto.
select count(*) as antal,max(version) as senaste,
       count(*) filter(where source='mcp-deploy-123') as nya,
       count(*) filter(where source='reconciled-20261230-metadata-only') as avstamda,
       (select count(*) from pg_index i join pg_class c on c.oid=i.indexrelid
        where c.relnamespace='public'::regnamespace and not i.indisvalid) as ogiltiga_index
from public.nordklart_schema_migrations;
select version,name,cardinality(statements),octet_length(statements[1]) as bytes,
       encode(sha256(convert_to(statements[1],'UTF8')),'hex') as digest
from supabase_migrations.schema_migrations;
