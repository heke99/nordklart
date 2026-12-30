-- Only for disposable lab copies. Counts and accounting aggregates only.
\ir yeartrace.sql
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '90s';
WITH test AS (
 SELECT i.id FROM invoices i JOIN customers c ON c.id=i.customer_id
 WHERE c.email ~ '^labjobs[0-9]*xlate@audit[.]example[.]org$'
), sent AS (
 SELECT r.invoice_id, string_agg(reminder_level::text,',' ORDER BY sent_at) AS levels,
        count(distinct sent_at::date) AS days, count(fee_journal_entry_id) AS booked, sum(reminder_fee) AS fees
 FROM invoice_reminders r JOIN test t ON t.id=r.invoice_id WHERE send_status='sent' GROUP BY r.invoice_id
)
SELECT 'late',levels,days,booked,fees,count(*) FROM sent GROUP BY 2,3,4,5 ORDER BY 2,3,4,5;
SELECT 'reminders',send_status,count(*),count(response_type),count(fee_journal_entry_id)
 FROM invoice_reminders r JOIN invoices i ON i.id=r.invoice_id JOIN customers c ON c.id=i.customer_id
 WHERE c.email ~ '^labjobs[0-9]*x[a-z]+@audit[.]example[.]org$' GROUP BY 2 ORDER BY 2;
SELECT 'recurring',r.status,count(*),count(r.invoice_id),count(*) filter(where r.error like '%ore_rounding%')
 FROM recurring_invoice_runs r JOIN recurring_invoice_schedules s ON s.id=r.schedule_id
 JOIN customers c ON c.id=s.customer_id WHERE c.email ~ '^labjobs[0-9]*xearly@audit[.]example[.]org$' GROUP BY 2 ORDER BY 2;
SELECT 'deliveries',status,count(*) FROM email_deliveries GROUP BY 2 ORDER BY 2;
SELECT 'annual-deadlines',count(distinct s.company_id),count(d.id) FROM company_settings s JOIN companies c ON s.company_id=c.id
 LEFT JOIN deadlines d ON d.company_id=s.company_id AND d.source='system' AND d.tax_deadline_type='arbetsgivardeklaration'
 AND d.due_date >= date_trunc('year',current_date)+interval '1 year'
 WHERE c.org_number LIKE '556086%' AND s.pays_salaries;
COMMIT;
