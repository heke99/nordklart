-- Local lab. Only synthetic counts, dates and monetary aggregates.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '90s';
SELECT 'posted-and-reversed',count(*),sum(n),count(*) filter(where n<2 or debit is distinct from credit),sum(debit),sum(credit)
FROM (SELECT e.id,count(l.id) n,sum(l.debit_amount) debit,sum(l.credit_amount) credit
      FROM journal_entries e LEFT JOIN journal_entry_lines l ON l.journal_entry_id=e.id
      WHERE e.status IN ('posted','reversed') GROUP BY e.id) t;
SELECT 'scope',e.status,count(*),count(*) filter(where e.company_id is distinct from p.company_id),
 count(*) filter(where e.entry_date not between p.period_start and p.period_end)
 FROM journal_entries e LEFT JOIN fiscal_periods p ON e.fiscal_period_id=p.id
 GROUP BY e.status ORDER BY e.status;
SELECT 'outside',e.status,e.entry_date,p.period_start,p.period_end,count(*),count(distinct e.company_id)
 FROM journal_entries e JOIN fiscal_periods p ON e.fiscal_period_id=p.id
 WHERE e.entry_date not between p.period_start and p.period_end
 GROUP BY 2,3,4,5 ORDER BY 2,3,4,5;
SELECT 'open-drafts-locked',count(*),count(distinct p.id)
 FROM journal_entries e JOIN fiscal_periods p ON e.fiscal_period_id=p.id
 WHERE e.status='draft' AND p.locked_at IS NOT NULL;
SELECT 'occupied-explanations',count(*) FROM voucher_gap_explanations g
WHERE EXISTS(SELECT 1 FROM journal_entries j WHERE j.fiscal_period_id=g.fiscal_period_id AND j.company_id=g.company_id
  AND j.status='posted' AND j.voucher_series=g.voucher_series AND j.voucher_number BETWEEN g.gap_start AND g.gap_end);
SELECT 'v1-lab-active',count(*) FROM api_keys WHERE revoked_at IS NULL AND name like 'Lab %';
SELECT 'agi',count(*) filter(where agi_generated_at is not null),count(*) filter(where agi_submitted_at is not null) FROM salary_runs;
COMMIT;
