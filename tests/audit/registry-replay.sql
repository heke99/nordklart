-- Local isolated PostgreSQL only. Both historical files run inside a rollback.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN
 IF inet_server_addr() IS NOT NULL THEN RAISE EXCEPTION 'Use an isolated local Unix socket'; END IF;
END $$;
\ir ../../supabase/migrations/20260925131001_seed_agent_atom_bodies.sql
CREATE TEMP TABLE earlier AS SELECT id,version,estimated_tokens,body FROM agent_atom_registry;
\ir ../../supabase/migrations/20260925142001_seed_agent_atom_bodies.sql
DO $$
DECLARE
  target text := 'horizontal/swedish-e-invoicing/swedish-cius-and-specifics';
BEGIN
 IF (SELECT count(*) FROM earlier) <> 108 OR
    (SELECT count(*) FROM agent_atom_registry WHERE updated_at=now()) <> 108 OR
    (SELECT count(*) FROM earlier e JOIN agent_atom_registry n USING(id) WHERE n.body IS DISTINCT FROM e.body) <> 1 OR
    NOT EXISTS (SELECT FROM earlier e JOIN agent_atom_registry n USING(id)
       WHERE e.id=target AND (e.version,e.estimated_tokens)=(3,3147)
         AND (n.version,n.estimated_tokens)=(4,3149) AND e.body<>n.body) THEN
   RAISE EXCEPTION 'Registry replay differs from the observed transitions';
 END IF;
END $$;
-- Test the text-only hypothesis against all 108 rows. Use the actual XML
-- elements: a blanket company number replacement would affect other examples.
UPDATE earlier
SET body = replace(replace(replace(body,
  '<cbc:RegistrationName>Gridex El AB</cbc:RegistrationName>',
  '<cbc:RegistrationName>Trafexa Nordic AB</cbc:RegistrationName>'),
  '<cbc:Name>Gridex El AB</cbc:Name>', '<cbc:Name>Trafexa Nordic AB</cbc:Name>'),
  '<cbc:CompanyID schemeID="0007">5567321000</cbc:CompanyID>',
  '<cbc:CompanyID schemeID="0007">5568554884</cbc:CompanyID>')
WHERE id='horizontal/swedish-e-invoicing/swedish-cius-and-specifics';
DO $$ BEGIN
 IF (SELECT count(*) FROM earlier e JOIN agent_atom_registry n USING(id) WHERE e.body=n.body) <> 108 OR
    (SELECT count(*) FROM earlier e JOIN agent_atom_registry n USING(id)
      WHERE (e.version,e.estimated_tokens) IS DISTINCT FROM (n.version,n.estimated_tokens)) <> 1 THEN
   RAISE EXCEPTION 'XML-only simulation no longer matches the text and metadata discrepancy';
 END IF;
END $$;
ROLLBACK;
