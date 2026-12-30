-- Compare the seven audited plans without exporting any Stripe references.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '8s';
SELECT p.code, count(*) active_versions, count(nullif(trim(v.stripe_price_id),'')) with_price, min(v.price_excl_vat) ex_vat,min(v.currency) currency,min(v.billing_interval::text) billing_interval,min(v.trial_days) trial_days
FROM public.platform_plan_versions v
JOIN public.platform_price_plans p ON p.id=v.plan_id
WHERE v.status='active' AND p.code IN ('agency_plus','agency_pro','agency_start','company_plus','company_pro','company_start','year_end_one_time')
GROUP BY p.code ORDER BY p.code;
COMMIT;
