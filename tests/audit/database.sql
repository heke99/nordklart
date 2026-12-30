-- Aggregates for the artificial test companies only.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '90s';
SELECT 'journal' AS item, count(*) AS entries, count(*) FILTER (WHERE debit <> credit OR lines < 2) AS broken,
       sum(debit) AS debit, sum(credit) AS credit
FROM (
  SELECT j.id, count(l.id) AS lines, sum(l.debit_amount) AS debit, sum(l.credit_amount) AS credit
  FROM journal_entries j LEFT JOIN journal_entry_lines l ON l.journal_entry_id=j.id
  WHERE j.status='posted' GROUP BY j.id
) s;
SELECT 'duplicates', count(*) FROM (
  SELECT 1 FROM journal_entries WHERE status='posted'
  GROUP BY company_id,fiscal_period_id,voucher_series,voucher_number HAVING count(*)>1
) t;
SELECT 'orphans', count(*) FROM journal_entry_lines l LEFT JOIN journal_entries j ON j.id=l.journal_entry_id WHERE j.id IS NULL;
SELECT 'period',p.name,count(DISTINCT j.id),
       sum(l.debit_amount-l.credit_amount) FILTER(WHERE account_number='1930') AS bank,
       sum(l.credit_amount-l.debit_amount) FILTER(WHERE account_number='2611') AS vat,
       sum(l.credit_amount-l.debit_amount) FILTER(WHERE account_number='3001') AS revenue
FROM fiscal_periods p JOIN journal_entries j ON j.fiscal_period_id=p.id
JOIN journal_entry_lines l ON l.journal_entry_id=j.id
WHERE j.status='posted' GROUP BY p.name ORDER BY p.name;
SELECT 'records', (SELECT count(*) FROM customers), (SELECT count(*) FROM suppliers),
       (SELECT count(*) FROM articles), (SELECT count(*) FROM invoices),
       (SELECT count(*) FROM journal_entry_lines);
SELECT 'pending-validation',conrelid::regclass,conname FROM pg_constraint
WHERE connamespace='public'::regnamespace AND NOT convalidated ORDER BY conname;
SELECT 'db-job',jobname,schedule FROM cron.job ORDER BY jobname;
COMMIT;
