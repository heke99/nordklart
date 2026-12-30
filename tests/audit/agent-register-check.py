"""Generate read-only comparison from the entire seed interpreted by PostgreSQL.

Run against an isolated local test database. No live database is required.
Pipe the output to the read-only connection for the environment to compare.
"""
import os
from pathlib import Path
import subprocess

seed = Path('supabase/migrations/20260925142001_seed_agent_atom_bodies.sql')
assert os.environ.get('PGHOST','').startswith('/'), 'Use a local PostgreSQL socket'
src = seed.read_text().split('ON CONFLICT (id) DO UPDATE SET')[0]
src = src[src.index('INSERT INTO public.agent_atom_registry'):].replace(
    'INSERT INTO public.agent_atom_registry', 'INSERT INTO pg_temp.expected_atoms', 1)
fields = 'tier,title,description,sni_prefixes,trigger_signals,estimated_tokens,body_path,body,parent_atom_id,version,schema_version'
sql = f"""BEGIN;
CREATE TEMP TABLE expected_atoms AS SELECT id,{fields} FROM public.agent_atom_registry WITH NO DATA;
{src};
SELECT format('(%L,%L,%L)',id,md5(body),md5(jsonb_build_array({fields})::text)) FROM expected_atoms ORDER BY id;
ROLLBACK;
"""
rows = subprocess.run(['psql','-XAtq','-v','ON_ERROR_STOP=1'],input=sql,text=True,capture_output=True,check=True).stdout.splitlines()
assert len(rows) == 108
print('WITH expected(id,body_hash,row_hash) AS (VALUES')
print(',\n'.join(rows))
print(f"""), actual AS (
  SELECT id,md5(body) AS actual_body,md5(jsonb_build_array({fields})::text) AS actual_row
  FROM public.agent_atom_registry
)
SELECT count(*) AS compared,
  count(*) FILTER (WHERE body_hash IS DISTINCT FROM actual_body) AS body_differences,
  count(*) FILTER (WHERE row_hash IS DISTINCT FROM actual_row) AS row_differences,
  (SELECT count(*) FROM public.nordklart_schema_migrations WHERE version='{seed.name}') AS ledger_rows
FROM expected FULL JOIN actual USING(id);""")
