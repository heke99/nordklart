#!/usr/bin/env bash
# Run from repo root with PostgreSQL 17 tools on PATH. Only uses its own Unix socket.
set -euo pipefail
tmp=$(mktemp -d)
initdb -D "$tmp/data" --no-locale --encoding=UTF8 --auth-local=trust --auth-host=reject --username=probe --no-sync >/dev/null
pg_ctl -D "$tmp/data" -o "-c listen_addresses='' -k $tmp" -l "$tmp/log" -w start >/dev/null
trap 'pg_ctl -D "$tmp/data" -w stop >/dev/null' EXIT
{
cat <<'SQL'
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE TABLE annual_report_projects(id int,company_id int,fiscal_period_id int,current_version_id int,status text,annual_report_locked boolean,submission_blocked boolean,updated_at timestamptz);
CREATE TABLE annual_report_versions(id int,status text,ixbrl_document_id uuid,ixbrl_sha256 text,combined_sha256 text,filed_at timestamptz,registered_at timestamptz,version_number int default 7);
CREATE TABLE arsredovisning_submissions(id int,company_id int,fiscal_period_id int,user_id int,status text,archived_document_id uuid,dokument_id uuid,payload_hash text,uploaded_at timestamptz,registered_at timestamptz, environment text, idnummer text, created_at timestamptz default now(),handling_typ text default 'arsredovisning_komplett');
CREATE TABLE annual_report_audit_events(project_id int,company_id int,fiscal_period_id int,actor_user_id int,event_type text,affects_ledger boolean,report_version_id int,document_hash text,new_value jsonb);
INSERT INTO annual_report_projects VALUES (1,1,1,1,'signed',true,false,now());
INSERT INTO annual_report_versions VALUES (1,'signed','11111111-1111-1111-1111-111111111111','test','test',null,null);
SQL
sed -n '/^CREATE OR REPLACE FUNCTION/,/^\$\$;/p' supabase/migrations/20261229130000_annual_report_decisions.sql
sed -n '/^CREATE TRIGGER sync_annual_report_submission_status/,/EXECUTE FUNCTION public.sync_annual_report_submission_status();/p' supabase/migrations/20260731171000_annual_report_finalization_and_controlled_reopen.sql
cat supabase/migrations/20261229201100_annual_submission_receipts.sql
cat supabase/migrations/20261229201500_annual_submission_sequence.sql
} | psql -X -v ON_ERROR_STOP=1 -Atq -h "$tmp" -U probe -d postgres
node tests/audit/annual-status.cjs "$tmp"
