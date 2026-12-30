-- Aggregate measurements only, run on the stopped-writer sample in pgflow10.
\ir yeartrace.sql
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '90s';
-- Independent line totals, without grouping rows by journal entry.
SELECT 'direct-lines', count(*),sum(l.debit_amount),sum(l.credit_amount)
 FROM journal_entry_lines l WHERE EXISTS
 (SELECT 1 FROM journal_entries e WHERE e.id=l.journal_entry_id AND e.status IN ('posted','reversed'));
SELECT 'schema',table_name,column_name,EXISTS(SELECT 1 FROM information_schema.columns x
 WHERE x.table_schema='public' AND x.table_name=probe.table_name AND x.column_name=probe.column_name)
 FROM (VALUES ('invoices','ore_rounding'),('company_settings','bank_name'),
 ('company_settings','clearing_number'),('company_settings','account_number'),
 ('company_settings','invoice_default_notes')) probe(table_name,column_name);
SELECT 'salary',monthly_salary,count(*),count(employment_end),count(*) filter(where bank_account_number='saknas'),
 count(*) filter(where exists(select from employee_benefits b where b.company_id=e.company_id and b.employee_id=e.id))
 FROM employees e JOIN companies c ON c.id=e.company_id WHERE c.org_number LIKE '556089%'
 GROUP BY 2 ORDER BY 2;
SELECT 'agi',count(*),sum(total_tax),sum(total_avgifter),count(submitted_at)
 FROM agi_declarations d JOIN companies c ON c.id=d.company_id WHERE c.org_number LIKE '556089%';
SELECT 'default-settings',invoice_default_days,(select count(*) from jsonb_object_keys(s.default_voucher_series_per_source_type::jsonb)),
 default_voucher_series_per_source_type->>'manual',count(*)
 FROM company_settings s JOIN companies c ON c.id=s.company_id
 WHERE c.org_number LIKE '556104%' GROUP BY 2,3,4 ORDER BY 2,3,4;
SELECT 'cash-file',count(*),count(document_id),count(journal_entry_id),
 (select count(*) from document_attachments d JOIN companies k ON k.id=d.company_id WHERE k.org_number LIKE '556106%')
 FROM transactions t JOIN companies c ON c.id=t.company_id WHERE c.org_number LIKE '556106%';
SELECT 'drafts',i.total,i.vat_amount,count(*)
 FROM invoices i JOIN companies c ON c.id=i.company_id WHERE c.org_number LIKE '556105%' AND i.status='draft'
 GROUP BY 2,3 ORDER BY 2,3;
SELECT 'schedules',status,auto_send,count(*),sum(generated_count)
 FROM recurring_invoice_schedules s JOIN companies c ON c.id=s.company_id WHERE c.name='Testbolag A'
 GROUP BY 2,3 ORDER BY 2,3;
SELECT 'asset-decimals',a.disposed_proceeds,a.disposed_proceeds_vat,a.jamkning_amount,count(*)
 FROM assets a JOIN companies c ON c.id=a.company_id
 WHERE c.org_number LIKE '556107%' and a.name LIKE 'Decimalprov %'
 GROUP BY 2,3,4 ORDER BY 2,3,4;
SELECT 'asset-postings',l.account_number,count(*),sum(l.debit_amount),sum(l.credit_amount)
 FROM journal_entries e JOIN companies c ON c.id=e.company_id JOIN journal_entry_lines l ON l.journal_entry_id=e.id
 WHERE c.org_number LIKE '556107%' and e.description LIKE 'Avyttring av tillgång: Decimalprov %' and e.status='posted'
 GROUP BY 2 ORDER BY 2;
SELECT 'workspace',active_workspace_type,count(*),count(*) filter(where c.name='Testbolag A'),count(active_agency_id)
 FROM user_preferences p JOIN auth.users u ON u.id=p.user_id JOIN companies c ON c.id=p.active_company_id
 WHERE u.email IN ('owner@audit.example.org','viewer@audit.example.org','admin@audit.example.org')
 GROUP BY 2;
COMMIT;
