begin read only;
set local statement_timeout = '8s';
select count(*) as checkout_rows,
  count(*) filter(where payment_status in ('unpaid','failed')) as unpaid_failed,
  count(*) filter(where payment_status in ('unpaid','failed') and gross_paid_minor > 0) as unpaid_failed_positive,
  count(*) filter(where status='completed' and payment_status='unpaid') as completed_unpaid,
  count(*) filter(where refunded_minor > 0) as refunded,
  count(*) filter(where refunded_minor > gross_paid_minor) as excess_refunds
from public.billing_checkout_sessions;
commit;
