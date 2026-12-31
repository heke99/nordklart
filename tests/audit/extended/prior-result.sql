-- Only for a throwaway copy of the local volume fixture, after migrations 581 and 582.
DO $$
DECLARE
  actor uuid;
  company uuid;
  first_year uuid;
  next_year uuid;
  entry uuid;
  preview uuid;
  income boolean;
  product uuid;
  evidence uuid;
  cash record;
BEGIN
  IF current_setting('nordklart.disposable_copy', true) IS DISTINCT FROM 'prior_result'
     OR current_setting('port') <> '58433' THEN RAISE EXCEPTION 'Disposable fixture required'; END IF;
  SELECT product_id INTO STRICT product FROM platform_price_plans WHERE code='year_end_one_time';
  FOREACH income IN ARRAY ARRAY[true,false] LOOP
    SELECT id INTO STRICT actor FROM auth.users WHERE email =
      CASE WHEN income THEN 'owner@audit.example.org' ELSE 'admin@audit.example.org' END;
    INSERT INTO companies(name,entity_type,org_number,created_by)
      VALUES (CASE WHEN income THEN 'Omföring Vinst AB' ELSE 'Omföring Förlust AB' END,
        'aktiebolag',CASE WHEN income THEN '5561000127' ELSE '5561000128' END,actor) RETURNING id INTO company;
    INSERT INTO company_members(company_id,user_id,role) VALUES(company,actor,'owner');
    INSERT INTO company_settings(company_id,accounting_method,onboarding_complete)
      VALUES(company,'accrual',true) ON CONFLICT(company_id) DO UPDATE SET onboarding_complete=true;
    UPDATE user_preferences SET active_company_id=company WHERE user_id=actor;
    INSERT INTO fiscal_periods(user_id,company_id,name,period_start,period_end)
      VALUES(actor,company,'2025','2025-01-01','2025-06-30') RETURNING id INTO first_year;
    INSERT INTO one_time_purchases(company_id,product_id,purchase_type,status,fiscal_period_id,
      permanent_access,access_starts_at,paid_at,created_by)
      VALUES(company,product,'year_end','active',first_year,true,now(),now(),actor);
    INSERT INTO journal_entries(user_id,company_id,fiscal_period_id,voucher_number,voucher_series,
      entry_date,description,source_type,status)
      VALUES(actor,company,first_year,0,'A','2025-03-01','Test','manual','draft') RETURNING id INTO entry;
    INSERT INTO journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount)
      VALUES(entry,CASE WHEN income THEN '1680' ELSE '5010' END,123.45,0),
            (entry,CASE WHEN income THEN '3001' ELSE '2990' END,0,123.45);
    PERFORM commit_journal_entry(company,entry);
    evidence := gen_random_uuid();
    INSERT INTO document_attachments(id,user_id,company_id,storage_path,file_name,file_size_bytes,
      mime_type,sha256_hash,uploaded_by,upload_source)
      VALUES(evidence,actor,company,'documents/'||actor||'/'||evidence||'.pdf','test.pdf',1024,
        'application/pdf',rpad(replace(evidence::text,'-',''),64,'0'),actor,'file_upload');
    FOR cash IN SELECT * FROM year_end_cash_reconciliation_status(company,first_year)
      WHERE reconciliation_mode='manual' AND NOT is_reconciled LOOP
      PERFORM record_year_end_manual_cash_reconciliation(company,first_year,actor,
        cash.cash_account_id,cash.ledger_balance,evidence,'test-'||gen_random_uuid());
    END LOOP;
    preview := (create_year_end_preview(company,first_year,actor,'{}')->>'preview_id')::uuid;
    next_year := (execute_year_end_closing(company,first_year,actor,'first',NULL,preview)->>'next_period_id')::uuid;
    IF income THEN
      INSERT INTO one_time_purchases(company_id,product_id,purchase_type,status,fiscal_period_id,
        permanent_access,access_starts_at,paid_at,created_by)
        VALUES(company,product,'year_end','active',next_year,true,now(),now(),actor);
    ELSE
      INSERT INTO company_subscriptions(company_id,plan_id,plan_version_id,status,external_provider,external_subscription_id)
        SELECT company,pv.plan_id,pv.id,'active','stripe','sub_'||gen_random_uuid()
        FROM platform_plan_versions pv JOIN platform_price_plans pp ON pp.id=pv.plan_id
        WHERE pp.code='company_plus' AND pv.status='active' ORDER BY pv.version_number DESC LIMIT 1;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM year_end_db_blockers(company,next_year) WHERE code='prior_result_on_2099')
      THEN RAISE EXCEPTION 'Missing initial blocker'; END IF;
  END LOOP;
END $$;
