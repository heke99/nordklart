-- Read only. Summaries in the disposable Lab A, no names/identifiers in output.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '90s';
SELECT id lab_id FROM companies WHERE name='Testbolag A' \gset
SELECT 'Postade och vända i A, rader, ojämna verifikationer, debet, kredit';
SELECT count(*),sum(n),count(*) filter(where n<2 or dr is null or cr is null or dr<>cr),sum(dr),sum(cr)
FROM (SELECT e.id,count(l.id) n,sum(l.debit_amount) dr,sum(l.credit_amount) cr
      FROM journal_entries e LEFT JOIN journal_entry_lines l ON l.journal_entry_id=e.id
      WHERE e.company_id=:'lab_id' AND e.status IN ('posted','reversed') GROUP BY e.id) t;
SELECT 'Lager 2024 i A, tid i UTC. Status, serie, nummer, utkast skapat, bokfört, netto 1460 och 4960';
SELECT j.status,j.voucher_series,j.voucher_number,
 to_char(j.created_at at time zone 'UTC','HH24:MI:SS.MS'),
 to_char(j.committed_at at time zone 'UTC','HH24:MI:SS.MS'),
 sum(l.debit_amount-l.credit_amount) FILTER(WHERE l.account_number='1460'),
 sum(l.debit_amount-l.credit_amount) FILTER(WHERE l.account_number='4960')
FROM journal_entries j JOIN journal_entry_lines l ON j.id=l.journal_entry_id
WHERE j.company_id=:'lab_id' AND j.source_type='year_end_inventory' AND j.entry_date='2024-12-31'
GROUP BY j.id ORDER BY j.voucher_number;
SELECT 'Registreringar utan leverantörsfaktura i A. Antal och netto 2440, 2641, 6110';
SELECT count(distinct j.id),
 sum(l.debit_amount-l.credit_amount) FILTER(WHERE l.account_number='2440'),
 sum(l.debit_amount-l.credit_amount) FILTER(WHERE l.account_number='2641'),
 sum(l.debit_amount-l.credit_amount) FILTER(WHERE l.account_number='6110')
FROM journal_entries j JOIN journal_entry_lines l ON j.id=l.journal_entry_id
LEFT JOIN supplier_invoices s ON s.company_id=j.company_id AND s.id=j.source_id
WHERE j.company_id=:'lab_id' AND j.source_type='supplier_invoice_registered' AND j.status='posted' AND s.id IS NULL;
SELECT 'Bankprov i A med olika aktiva direkt- och grupplänkar. Antal bankrader, summa bank, netto 1930 över berörda verifikationer';
WITH tx AS (
 SELECT t.id,t.amount,j.id grouped,d.id direct
 FROM transactions t JOIN transaction_voucher_links l ON l.company_id=t.company_id AND l.transaction_id=t.id AND l.role='bank_line'
 JOIN journal_entries j ON j.company_id=t.company_id AND j.id=l.journal_entry_id AND j.status='posted'
 JOIN journal_entries d ON d.company_id=t.company_id AND d.id=t.journal_entry_id AND d.status='posted'
 WHERE t.company_id=:'lab_id' AND t.description LIKE 'BANKLAB%' AND j.id<>d.id
), entries AS (SELECT grouped AS id FROM tx UNION SELECT direct FROM tx)
SELECT (SELECT count(*) FROM tx),(SELECT sum(amount) FROM tx),sum(l.debit_amount-l.credit_amount)
FROM entries e JOIN journal_entry_lines l ON e.id=l.journal_entry_id WHERE l.account_number='1930';
COMMIT;
