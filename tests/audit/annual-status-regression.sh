#!/usr/bin/env bash
# Run from repo root with PostgreSQL 17 tools on PATH. Only uses its own Unix socket.
set -euo pipefail
tmp=$(mktemp -d)
initdb -D "$tmp/data" --no-locale --encoding=UTF8 --auth-local=trust --auth-host=reject --username=probe --no-sync >/dev/null
pg_ctl -D "$tmp/data" -o "-c listen_addresses='' -k $tmp" -l "$tmp/log" -w start >/dev/null
trap 'pg_ctl -D "$tmp/data" -w stop >/dev/null' EXIT
{
cat <<'SQL'
BEGIN;
CREATE TABLE annual_report_projects(id int,company_id int,fiscal_period_id int,current_version_id int,status text,annual_report_locked boolean,submission_blocked boolean,updated_at timestamptz);
CREATE TABLE annual_report_versions(id int,status text,ixbrl_document_id uuid,ixbrl_sha256 text,combined_sha256 text,filed_at timestamptz,registered_at timestamptz);
CREATE TABLE arsredovisning_submissions(id int,company_id int,fiscal_period_id int,user_id int,status text,archived_document_id uuid,dokument_id uuid,payload_hash text,uploaded_at timestamptz,registered_at timestamptz);
CREATE TABLE annual_report_audit_events(project_id int,company_id int,fiscal_period_id int,actor_user_id int,event_type text,affects_ledger boolean,report_version_id int,document_hash text,new_value jsonb);
INSERT INTO annual_report_projects VALUES (1,1,1,1,'signed',true,false,now());
INSERT INTO annual_report_versions VALUES (1,'signed','11111111-1111-1111-1111-111111111111','test','test',null,null);
SQL
sed -n '/^CREATE OR REPLACE FUNCTION/,/^\$\$;/p' supabase/migrations/20261229130000_annual_report_decisions.sql
sed -n '/^CREATE TRIGGER sync_annual_report_submission_status/,/EXECUTE FUNCTION public.sync_annual_report_submission_status();/p' supabase/migrations/20260731171000_annual_report_finalization_and_controlled_reopen.sql
cat <<'SQL'
INSERT INTO arsredovisning_submissions VALUES (1,1,1,1,'uploaded','11111111-1111-1111-1111-111111111111',null,'test',now(),null);
SELECT s.status,v.status,p.status FROM arsredovisning_submissions s CROSS JOIN annual_report_versions v CROSS JOIN annual_report_projects p;
UPDATE arsredovisning_submissions SET status='avslutad';
SELECT s.status,v.status,p.status FROM arsredovisning_submissions s CROSS JOIN annual_report_versions v CROSS JOIN annual_report_projects p;
DO $$
BEGIN
 IF NOT (SELECT submission_blocked AND status='filed' FROM annual_report_projects)
    OR EXISTS (SELECT FROM annual_report_versions WHERE registered_at IS NOT NULL)
    OR EXISTS (SELECT FROM annual_report_audit_events WHERE event_type='annual_report_registered') THEN
   RAISE EXCEPTION 'A closed case cannot be a registration';
 END IF;
END $$;
UPDATE arsredovisning_submissions SET status='registrerad';
UPDATE arsredovisning_submissions SET status='registrerad';
DO $$
BEGIN
 IF (SELECT count(*) FROM annual_report_audit_events WHERE event_type='annual_report_registered') <> 1
    OR NOT (SELECT status='registered' AND registered_at IS NOT NULL FROM annual_report_versions) THEN
   RAISE EXCEPTION 'Expected exactly one registration';
 END IF;
END $$;
SELECT event_type FROM annual_report_audit_events;
ROLLBACK;
SQL
} | psql -X -v ON_ERROR_STOP=1 -Atq -h "$tmp" -U probe -d postgres
