-- Kör med psql -X -v ON_ERROR_STOP=1 -At -F $'\t' i den lokala testkopian.
begin read only;
select current_setting('data_directory') like '%/pghel14' as lab \gset
\if :lab
with b as (
  select journal_entry_id, count(*) as n, sum(debit_amount) as d, sum(credit_amount) as c,
   count(*) filter(where coalesce(debit_amount,0)>0 and coalesce(credit_amount,0)>0) as both_sides
  from journal_entry_lines group by journal_entry_id
), j as (
  select e.*, b.n,b.d,b.c,b.both_sides,
   (p.id is null or e.entry_date not between p.period_start and p.period_end) outside_period,
   count(*) over (partition by e.company_id, e.fiscal_period_id,e.voucher_series,e.voucher_number) mult,
   (e.reversed_by_id is not null and rev.reverses_id is distinct from e.id) missing_reverse
  from journal_entries e left join b on b.journal_entry_id=e.id
   left join fiscal_periods p on p.id=e.fiscal_period_id and p.company_id=e.company_id
   left join journal_entries rev on rev.id=e.reversed_by_id and rev.company_id=e.company_id
  where e.status in ('posted','reversed')
)
select 'Verifikationer',count(*) from j union all
select 'Med status reversed',count(*) from j where status='reversed' union all
select 'Konteringsrader',sum(n) from j union all
select 'Debet avviker från kredit',count(*) from j where d is distinct from c union all
select 'Färre än två rader',count(*) from j where coalesce(n,0)<2 union all
select 'Rader med både debet och kredit',sum(both_sides) from j union all
select 'Fel eller saknad period',count(*) from j where outside_period union all
select 'Dubbletter i samma företag, period och serie',count(*) from j where mult>1 and voucher_number is not null union all
select 'Saknad bakåtlänk för angiven vändning',count(*) from j where missing_reverse;
\else
\echo 'Requires a pghel14 fixture'
\quit
\endif
rollback;
