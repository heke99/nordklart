SELECT '502' k,count(*) n FROM (SELECT FROM public.billing_checkout_sessions WHERE checkout_kind='one_time' AND fiscal_period_id IS NOT NULL AND status IN ('created','open') GROUP BY company_id,fiscal_period_id HAVING count(*)>1) q
UNION ALL SELECT '511s',count(*) FROM (SELECT FROM public.accrual_schedules WHERE supplier_invoice_item_id IS NOT NULL AND status<>'cancelled' GROUP BY company_id,supplier_invoice_item_id HAVING count(*)>1) q
UNION ALL SELECT '511c',count(*) FROM (SELECT FROM public.accrual_schedules WHERE invoice_item_id IS NOT NULL AND status<>'cancelled' GROUP BY company_id,invoice_item_id HAVING count(*)>1) q
UNION ALL SELECT '517p',count(*) FROM public.fiscal_periods WHERE period_end<>(date_trunc('month',period_end)+interval '1 month - 1 day')::date
UNION ALL SELECT '517i',count(*) FROM public.company_invitations WHERE role NOT IN ('admin','member','viewer','accountant','auditor')
UNION ALL SELECT '522multi',count(*) FROM (SELECT FROM public.invoice_financing_applications WHERE status IN ('paid_out','settled','recourse') GROUP BY company_id,invoice_id HAVING count(*)>1) q
UNION ALL SELECT '522',count(*) FROM public.invoices i JOIN public.invoice_financing_applications a ON i.company_id=a.company_id AND i.id=a.invoice_id WHERE a.status IN ('paid_out','settled','recourse') AND i.status IN ('sent','overdue') AND i.remaining_amount=i.total AND i.paid_amount=0
UNION ALL SELECT '524',abs(1-regexp_count(pg_get_functiondef('public.historical_open_items_at(uuid,date)'::regprocedure),'when i.written_off_at is not null'))
UNION ALL SELECT '525',count(*) from public.fiscal_periods fp where fp.continuity_verified and fp.opening_balance_entry_id is null and not fp.opening_balances_set
UNION ALL SELECT '529',count(*) from public.transactions where potential_invoice_id is not null
UNION ALL SELECT '543',count(*) FROM (SELECT 1 FROM public.agency_clients WHERE status <> 'ended' GROUP BY agency_id,company_id HAVING count(*)>1) d
UNION ALL SELECT '547', (to_regprocedure('public.list_fiscal_period_entries_with_related(uuid,uuid,boolean,text,date,date,text,integer,integer)') IS NULL)::integer
UNION ALL SELECT '566',count(*) FROM (SELECT 1 FROM public.arsredovisning_submissions WHERE status IN ('uploaded','inkommen','forelagd','komplettering') OR (status='kontrollerad' AND archived_document_id IS NOT NULL) GROUP BY company_id,fiscal_period_id,environment HAVING count(*)>1) d
UNION ALL SELECT '568',count(*) FROM (SELECT 1 FROM public.skattekonto_transactions WHERE journal_entry_id IS NOT NULL GROUP BY company_id,journal_entry_id HAVING count(*)>1) d
