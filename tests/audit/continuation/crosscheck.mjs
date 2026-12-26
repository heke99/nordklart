// Final read-only reconciliation of Lab A. Includes preliminary test runs.
import { suite, sql, fixture } from './suite.mjs'
const company = fixture.company
const rows = sql(`begin isolation level repeatable read read only;
set local statement_timeout='90s';
with sums as (
 select j.id,j.fiscal_period_id,j.voucher_series,j.voucher_number,count(l.id) n,sum(l.debit_amount) dr,sum(l.credit_amount) cr
 from journal_entries j left join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='${company}' and j.status in ('posted','reversed') group by j.id)
select count(*),sum(n),count(*) filter(where n<2 or dr is null or cr is null or dr<>cr),sum(dr),sum(cr),
 count(*)-count(distinct(fiscal_period_id,voucher_series,voucher_number)) from sums;
select count(*) filter(where p.id is null),count(*) filter(where j.entry_date not between p.period_start and p.period_end) from journal_entries j
 left join fiscal_periods p on p.id=j.fiscal_period_id and j.company_id=p.company_id where j.company_id='${company}' and j.status in ('posted','reversed');
select count(distinct j.id),coalesce(sum(l.debit_amount-l.credit_amount) filter(where l.account_number='2440'),0)
 from journal_entries j left join supplier_invoices s on j.source_id=s.id and j.company_id=s.company_id
 join journal_entry_lines l on j.id=l.journal_entry_id
 where j.company_id='${company}' and j.source_type='supplier_invoice_registered' and j.status='posted' and s.id is null;
select count(*),coalesce(sum(t.amount),0),coalesce(sum(l.allocated_amount),0)
 from transactions t join transaction_voucher_links l on l.company_id=t.company_id and l.transaction_id=t.id and l.role='bank_line'
 join journal_entries j on l.journal_entry_id=j.id and j.company_id=t.company_id and j.status='posted'
 join journal_entries j2 on t.journal_entry_id=j2.id and j2.company_id=t.company_id and j2.status='posted'
 where t.company_id='${company}' and t.description like 'BANKLAB%' and j.id<>j2.id;
select count(*) from transactions t join journal_entries j on j.id=t.journal_entry_id and t.company_id=j.company_id
 where t.company_id='${company}' and t.description like 'BANKLAB%' and (t.invoice_id is not null or t.supplier_invoice_id is not null) and t.is_business is null and j.status='posted';
select count(*) from information_schema.columns where table_schema='public' and table_name='sie_account_mappings' and column_name='user_id' and is_nullable='NO' and column_default is null;
commit;`)
  .split('\n')
  .map((s) => s.split('|').map(Number))
if (rows.length !== 6 || !rows.flat().every(Number.isFinite)) throw Error('Missing aggregate')
await suite('crosscheck', async ({ compare }) => {
  const [[entries, lines, bad, dr, cr, dupes], period, missing, bank, settled, required] = rows
  compare(
    'Minst 100 140 bokförda och vända verifikationer och 300 412 rader, utfall ' + entries + ' och ' + lines,
    [entries >= 100140, lines >= 300412],
    [true, true],
  )
  compare('Färre än två rader eller obalans per verifikation', bad, 0)
  compare('Samlad debet mot kredit i kronor', dr, cr)
  compare('Dubbla verifikationsnummer inom period och serie', dupes, 0)
  compare('Period saknas eller datum utanför perioden', period, [0, 0])
  compare('Bokförda registreringar utan leverantörsfaktura och netto på 2440', missing, [0, 0])
  compare('Bankrader med olika aktiva direkt- och grupplänkar, belopp och allokering', bank, [0, 0, 0])
  compare('Fakturabetalningar i bankprovet med bokföring utan företagsstatus', settled[0], 0)
  compare('SIE kräver användarfält utan standardvärde', required[0], 1)
  console.log('Lab A', entries, lines)
})
