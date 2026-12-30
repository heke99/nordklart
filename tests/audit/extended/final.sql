-- Local lab. Only synthetic counts and monetary aggregates.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '90s';
SELECT 'posted-and-reversed',count(*),sum(n),count(*) filter(where n<2 or debit is distinct from credit),sum(debit),sum(credit)
FROM (SELECT e.id,count(l.id) n,sum(l.debit_amount) debit,sum(l.credit_amount) credit
      FROM journal_entries e LEFT JOIN journal_entry_lines l ON l.journal_entry_id=e.id
      WHERE e.status IN ('posted','reversed') GROUP BY e.id) t;
SELECT 'scope',count(*) filter(where e.company_id is distinct from p.company_id),
 count(*) filter(where e.entry_date not between p.period_start and p.period_end)
 FROM journal_entries e LEFT JOIN fiscal_periods p ON e.fiscal_period_id=p.id;
SELECT 'sales',status,count(*),sum(total),sum(paid_amount),sum(remaining_amount)
 FROM invoices GROUP BY status ORDER BY status;
SELECT 'payments',count(*),sum(l.debit_amount) FROM journal_entries e JOIN journal_entry_lines l ON e.id=l.journal_entry_id
 WHERE e.source_type='invoice_paid' AND e.status='posted' AND l.account_number='1930';
SELECT 'payroll',status,count(*),sum(total_gross),sum(total_tax),sum(total_net) FROM salary_runs GROUP BY status ORDER BY status;
SELECT 'active-staging',adjustment_group,count(*),sum((calculation_payload->'request'->>'amount')::numeric),sum((journal_lines->0->>'debit_amount')::numeric)
 FROM year_end_staged_adjustments WHERE status IN ('approved','included_in_preview') GROUP BY adjustment_group ORDER BY adjustment_group;
SELECT 'imports',status,count(*) FROM sie_imports GROUP BY status ORDER BY status;
SELECT 'bank',count(*),sum(amount) FROM transactions WHERE description='LAB LEV';
SELECT 'signup',status,count(*) FROM signup_drafts GROUP BY status ORDER BY status;
COMMIT;
