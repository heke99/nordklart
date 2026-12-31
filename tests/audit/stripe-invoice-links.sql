-- Aggregate only. Count matched pairs rather than distinct invoice numbers.
begin read only;
set local statement_timeout = '8s';
select
  (select count(*) from public.billing_checkout_sessions where stripe_invoice_id is not null) as referenced_checkouts,
  (select count(*) from public.stripe_invoice_records) as invoices,
  count(*) as matched_pairs,
  count(*) filter (where c.company_id <> i.company_id) as company_conflicts,
  count(*) filter (where c.stripe_customer_id <> i.stripe_customer_id) as customer_conflicts,
  count(*) filter (where c.stripe_subscription_id <> i.stripe_subscription_id) as subscription_conflicts,
  count(*) filter (where c.checkout_kind = 'one_time' and i.stripe_subscription_id is not null) as kind_conflicts,
  count(*) filter (where upper(i.currency) is distinct from upper(c.currency)) as currency_conflicts
from public.billing_checkout_sessions c
join public.stripe_invoice_records i using (stripe_invoice_id);
commit;
