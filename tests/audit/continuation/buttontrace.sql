-- Disposable pgflow9 only. Reconcile synthetic test groups without returning names or IDs.
\ir yeartrace.sql
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '90s';
WITH totals AS (
 SELECT i.id,i.supplier_invoice_number AS split,
  sum(l.debit_amount) filter(where l.account_number='6071') AS cost,
  sum(l.debit_amount) filter(where l.account_number='2641') AS vat,
  sum(l.credit_amount) filter(where l.account_number='2893') AS paid,
  sum(l.debit_amount-l.credit_amount) AS difference
 FROM supplier_invoices i JOIN companies c ON c.id=i.company_id
 JOIN journal_entries j ON j.company_id=i.company_id AND j.source_id=i.id AND j.status='posted'
 JOIN journal_entry_lines l ON l.journal_entry_id=j.id
 WHERE c.org_number LIKE '556092%' AND i.supplier_invoice_number ~ '^KR[0-9-]+$'
 GROUP BY i.id,i.supplier_invoice_number
)
SELECT 'representation',split,cost,vat,paid,difference,count(*) FROM totals GROUP BY 2,3,4,5,6 ORDER BY 2,3;
SELECT 'skattekonto',t.transaktionsdatum,t.belopp_skatteverket,coalesce(j.status::text,'-'),count(*)
 FROM skattekonto_transactions t JOIN companies c ON c.id=t.company_id
 LEFT JOIN journal_entries j ON j.id=t.journal_entry_id AND j.company_id=t.company_id
 WHERE c.org_number LIKE '556094%' GROUP BY 2,3,4 ORDER BY 2,3,4;
SELECT 'demo',count(*),count(*) filter(where s.is_sandbox),
 count(*) filter(where exists(select 1 from customers k where k.company_id=c.id)),
 count(*) filter(where exists(select 1 from invoices i where i.company_id=c.id))
 FROM companies c JOIN auth.users u ON u.id=c.created_by
 LEFT JOIN company_settings s ON s.company_id=c.id WHERE u.is_anonymous;
SELECT 'signup-recovery',status,count(*),count(distinct provisioned_company_id)
 FROM signup_drafts WHERE login_email like 'labrec%@audit.example.org' GROUP BY 2 ORDER BY 2;
SELECT 'new-team',count(*),count(m.id),count(*) filter(where m.status='active')
 FROM company_invitations i JOIN companies c ON c.id=i.company_id
 LEFT JOIN company_members m ON m.company_id=i.company_id AND m.user_id=i.accepted_by
 WHERE c.org_number LIKE '556096%' AND i.status='accepted';
SELECT 'workspace',s.path,s.status,count(*),count(*) filter(where o.metadata->>'source'='dashboard_start_choice_fallback')
 FROM onboarding_sessions s JOIN companies c ON c.id=s.company_id
 LEFT JOIN onboarding_choices o ON o.session_id=s.id AND o.choice_key='starting_path'
 WHERE c.org_number LIKE '556098%' GROUP BY 2,3 ORDER BY 2,3;
SELECT 'schema',table_name,column_name,EXISTS(SELECT 1 FROM information_schema.columns x
 WHERE x.table_schema='public' AND x.table_name=probe.table_name AND x.column_name=probe.column_name)
 FROM (VALUES ('company_settings','preliminary_tax_monthly'),('customers','default_payment_terms')) probe(table_name,column_name);
COMMIT;
