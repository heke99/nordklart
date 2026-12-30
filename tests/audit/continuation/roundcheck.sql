-- Only aggregates, no identifiers. Use on the disposable synthetic lab.
\ir yeartrace.sql
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '60s';
SELECT 'year-end-v1', o.status,
 case when o.error->>'message'='YE_RESULT_INVALID' then 'YE_RESULT_INVALID' else '-' end,
 count(*)
FROM operations o JOIN companies c ON o.company_id=c.id
WHERE c.org_number LIKE '556071%' and o.operation_type='fiscal_periods.year_end'
GROUP BY 2,3 ORDER BY 2,3;
SELECT 'sie-v1',o.status,o.result->>'success',count(*)
FROM operations o JOIN companies c ON o.company_id=c.id
WHERE c.org_number LIKE '556071%' and o.operation_type='import.sie'
GROUP BY 2,3 ORDER BY 2,3;
SELECT 'sie-log',s.status,count(*),count(*) filter(where s.error_message like '%SIE_NEXT_PERIOD_LOCKED%')
FROM sie_imports s JOIN companies c ON c.id=s.company_id
WHERE c.org_number LIKE '556071%' GROUP BY 2 ORDER BY 2;
SELECT 'draft-without-customer',count(*) FROM invoices
WHERE customer_id IS NULL AND status='draft' AND notes ~ '^CL[0-9a-f]{8}$';
SELECT 'memory-without-content',count(*) FROM agent_memory a JOIN companies c ON c.id=a.company_id
WHERE c.org_number LIKE '556075%' and length(trim(a.content))=0;
SELECT 'billing-repair',i.status,count(*),sum(i.total),sum(i.remaining_amount),
  count(*) FILTER(WHERE EXISTS(SELECT 1 FROM invoice_payments p WHERE p.invoice_id=i.id)),
  count(*) FILTER(WHERE EXISTS(SELECT 1 FROM transactions t WHERE t.invoice_id=i.id))
FROM invoices i JOIN companies c ON c.id=i.company_id WHERE c.org_number LIKE '556077%'
AND i.invoice_number IN ('LAB3','LAB4') GROUP BY 2 ORDER BY 2;
SELECT 'agi-vs-effective',count(*),sum(a.total_tax),sum(e.effective),sum(a.total_tax-e.effective)
FROM agi_declarations a JOIN companies c ON c.id=a.company_id JOIN
(SELECT company_id,salary_run_id,sum(coalesce(tax_withheld_override,tax_withheld)) effective FROM salary_run_employees GROUP BY 1,2) e
ON a.company_id=e.company_id AND a.salary_run_id=e.salary_run_id
WHERE c.org_number LIKE '556079%' GROUP BY a.total_tax=e.effective ORDER BY 5;
COMMIT;
