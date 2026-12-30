-- F06. Read before scheduling migration 568. Any duplicate requires
-- reconciliation of the underlying vouchers and transaction history.
begin read only;
set local statement_timeout = '4s';
with grouped as (
  select count(*) as n
  from public.skattekonto_transactions
  where journal_entry_id is not null
  group by company_id, journal_entry_id
)
select now() as observed_at, count(*) filter (where n > 1) as duplicate_groups,
  coalesce(sum(n) filter (where n > 1), 0) as affected_rows,
  coalesce(sum(n),0) as linked_rows
from grouped;
rollback;
