-- Seed the complete example workspace in a single transaction. A network
-- retry returns the committed workspace. Any failed insert rolls it all back.
-- No arguments or caller-controlled rows. The caller must be anonymous.
-- All writes belong to a newly-created workspace of this user only.
create or replace function public.seed_demo_workspace()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_company uuid;
  v_today date := (now() at time zone 'Europe/Stockholm')::date;
  v_year int := extract(year from v_today);
  v_start date := make_date(v_year,1,1);
  v_period uuid;
  v_customer_1 uuid;
  v_customer_2 uuid;
  v_customer_3 uuid;
  v_invoice_1 uuid;
  v_invoice_2 uuid;
  v_invoice_3 uuid;
  v_invoice_4 uuid;
  v_entry_1 uuid;
  v_entry_2 uuid;
  v_deposit uuid;
  v_supplier_1 uuid;
  v_supplier_2 uuid;
  v_bill_1 uuid;
  v_bill_2 uuid;
  v_inbox uuid;
begin
  if v_user is null or (auth.jwt()->>'is_anonymous')::boolean is not true then
    raise exception 'Anonymous demo user required' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('demo:' || v_user, 0));
  select c.id into v_company from public.companies c
    join public.company_settings cs on cs.company_id=c.id
    where c.created_by=v_user and cs.is_sandbox
    order by c.created_at desc limit 1;
  if found then
    if not exists (select 1 from public.resolve_company_access(v_company) a where a.can_write) then
      raise exception 'Demo unavailable' using errcode='42501';
    end if;
    if not exists (select 1 from public.invoices i where i.company_id=v_company) then
      raise exception 'Incomplete legacy demo. Start a new demo.';
    end if;
    return jsonb_build_object('company_id',v_company,'seeded',false);
  end if;
  v_company := public.create_company_with_owner('Sandlådan Konsult','enskild_firma');
  if not exists (select 1 from public.resolve_company_access(v_company) a where a.can_write) then
    raise exception 'Demo unavailable' using errcode='42501';
  end if;
  update public.profiles set full_name='Demo Användare' where id=v_user;

  -- company_settings
  insert into public.company_settings (
    user_id, company_id, entity_type, company_name,
    org_number, address_line1, postal_code, city,
    country, f_skatt, vat_registered, vat_number,
    moms_period, fiscal_year_start_month, accounting_method, invoice_prefix,
    next_invoice_number, next_delivery_note_number, invoice_default_days, onboarding_step,
    onboarding_complete, is_sandbox)
  values (
    v_user, v_company, 'enskild_firma', 'Sandlådan Konsult',
    '199001011234', 'Demovägen 1', '111 22', 'Stockholm',
    'SE', true, true, 'SE199001011234',
    'quarterly', 1, 'accrual', 'F',
    5, 1, 30, 6,
    true, true);
  perform public.seed_chart_of_accounts(v_company, 'enskild_firma');

  -- fiscal_periods
  insert into public.fiscal_periods (
    user_id, company_id, name, period_start,
    period_end)
  values (
    v_user, v_company, 'Räkenskapsår ' || (v_year)::text || '', v_start,
    make_date(v_year,12,31)) returning id into v_period;

  -- customers
  insert into public.customers (
    user_id, company_id, name, customer_type,
    email, org_number, vat_number, vat_number_validated_at,
    address_line1, postal_code, city, country,
    default_payment_terms)
  values (
    v_user, v_company, 'Björk & Partner AB', 'swedish_business',
    'faktura@bjorkpartner.se', '5566778899', 'SE556677889901', now(),
    'Storgatan 10', '111 44', 'Stockholm', 'SE',
    30) returning id into v_customer_1;
  insert into public.customers (
    user_id, company_id, name, customer_type,
    email, org_number, vat_number, vat_number_validated_at,
    address_line1, postal_code, city, country,
    default_payment_terms)
  values (
    v_user, v_company, 'Schmidt GmbH', 'eu_business',
    'billing@schmidt.de', 'HRB 12345', 'DE123456789', now(),
    'Hauptstraße 5', '10115', 'Berlin', 'DE',
    30) returning id into v_customer_2;
  insert into public.customers (
    user_id, company_id, name, customer_type,
    email, address_line1, postal_code, city,
    country, default_payment_terms)
  values (
    v_user, v_company, 'Anna Lindström', 'individual',
    'anna.lindstrom@example.com', 'Lillgatan 3', '222 33', 'Malmö',
    'SE', 30) returning id into v_customer_3;

  -- invoices
  insert into public.invoices (
    user_id, company_id, customer_id, invoice_number,
    invoice_date, due_date, status, subtotal,
    vat_amount, total, vat_treatment, vat_rate,
    moms_ruta, document_type, paid_at, paid_amount)
  values (
    v_user, v_company, v_customer_1, 'F-2026001',
    greatest(v_today - 30, v_start), v_today, 'paid', 15000,
    3750, 18750, 'standard_25', 25,
    '10', 'invoice', greatest(v_today - 15, v_start), 18750) returning id into v_invoice_1;
  insert into public.invoices (
    user_id, company_id, customer_id, invoice_number,
    invoice_date, due_date, status, subtotal,
    vat_amount, total, vat_treatment, vat_rate,
    reverse_charge_text, document_type)
  values (
    v_user, v_company, v_customer_2, 'F-2026002',
    greatest(v_today - 15, v_start), v_today + 30, 'sent', 20000,
    0, 20000, 'reverse_charge', 0,
    'Reverse charge — buyer is liable for VAT', 'invoice') returning id into v_invoice_2;
  insert into public.invoices (
    user_id, company_id, customer_id, invoice_number,
    invoice_date, due_date, status, subtotal,
    vat_amount, total, vat_treatment, vat_rate,
    moms_ruta, document_type)
  values (
    v_user, v_company, v_customer_3, 'F-2026003',
    greatest(v_today - 30, v_start), greatest(v_today - 5, v_start), 'overdue', 5000,
    1250, 6250, 'standard_25', 25,
    '10', 'invoice') returning id into v_invoice_3;
  insert into public.invoices (
    user_id, company_id, customer_id, invoice_number,
    invoice_date, due_date, status, subtotal,
    vat_amount, total, vat_treatment, vat_rate,
    moms_ruta, document_type)
  values (
    v_user, v_company, v_customer_1, 'F-2026004',
    v_today, v_today + 30, 'draft', 8000,
    2000, 10000, 'standard_25', 25,
    '10', 'invoice') returning id into v_invoice_4;

  -- invoice_items
  insert into public.invoice_items (
    invoice_id, description, quantity, unit,
    unit_price, line_total, vat_rate)
  values (
    v_invoice_1, 'Webbutveckling — mars 2026', 30, 'tim',
    500, 15000, 25);
  insert into public.invoice_items (
    invoice_id, description, quantity, unit,
    unit_price, line_total, vat_rate)
  values (
    v_invoice_2, 'IT-konsulting — internationellt projekt', 40, 'tim',
    500, 20000, 0);
  insert into public.invoice_items (
    invoice_id, description, quantity, unit,
    unit_price, line_total, vat_rate)
  values (
    v_invoice_3, 'Hemsida & grafisk profil', 1, 'st',
    5000, 5000, 25);
  insert into public.invoice_items (
    invoice_id, description, quantity, unit,
    unit_price, line_total, vat_rate)
  values (
    v_invoice_4, 'Systemunderhåll april 2026', 16, 'tim',
    500, 8000, 25);

  -- journal_entries
  insert into public.journal_entries (
    user_id, company_id, fiscal_period_id, voucher_number,
    voucher_series, entry_date, description, source_type,
    source_id, status, committed_at)
  values (
    v_user, v_company, v_period, public.next_voucher_number(v_company, v_period, 'A'),
    'A', greatest(v_today - 30, v_start), 'Faktura F-2026001 — Björk & Partner AB', 'invoice_created',
    v_invoice_1, 'posted', greatest(v_today - 30, v_start)) returning id into v_entry_1;

  -- journal_entries
  insert into public.journal_entries (
    user_id, company_id, fiscal_period_id, voucher_number,
    voucher_series, entry_date, description, source_type,
    source_id, status, committed_at)
  values (
    v_user, v_company, v_period, public.next_voucher_number(v_company, v_period, 'A'),
    'A', greatest(v_today - 15, v_start), 'Betalning faktura F-2026001 — Björk & Partner AB', 'invoice_paid',
    v_invoice_1, 'posted', greatest(v_today - 15, v_start)) returning id into v_entry_2;

  -- journal_entry_lines
  insert into public.journal_entry_lines (
    journal_entry_id, account_number, account_id, debit_amount,
    credit_amount, sort_order)
  values (
    v_entry_1, '1510', (select a.id from public.chart_of_accounts a where a.company_id=v_company and a.account_number='1510'), 18750,
    0, 0);
  insert into public.journal_entry_lines (
    journal_entry_id, account_number, account_id, debit_amount,
    credit_amount, sort_order)
  values (
    v_entry_1, '3001', (select a.id from public.chart_of_accounts a where a.company_id=v_company and a.account_number='3001'), 0,
    15000, 1);
  insert into public.journal_entry_lines (
    journal_entry_id, account_number, account_id, debit_amount,
    credit_amount, sort_order)
  values (
    v_entry_1, '2611', (select a.id from public.chart_of_accounts a where a.company_id=v_company and a.account_number='2611'), 0,
    3750, 2);
  insert into public.journal_entry_lines (
    journal_entry_id, account_number, account_id, debit_amount,
    credit_amount, sort_order)
  values (
    v_entry_2, '1930', (select a.id from public.chart_of_accounts a where a.company_id=v_company and a.account_number='1930'), 18750,
    0, 0);
  insert into public.journal_entry_lines (
    journal_entry_id, account_number, account_id, debit_amount,
    credit_amount, sort_order)
  values (
    v_entry_2, '1510', (select a.id from public.chart_of_accounts a where a.company_id=v_company and a.account_number='1510'), 0,
    18750, 1);

  -- transactions
  insert into public.transactions (
    user_id, company_id, date, description,
    amount, category, is_business, merchant_name)
  values (
    v_user, v_company, greatest(v_today - 30, v_start), 'CLAS OHLSON STOCKHOLM',
    -450, 'expense_office', true, 'Clas Ohlson');
  insert into public.transactions (
    user_id, company_id, date, description,
    amount, category, is_business, merchant_name)
  values (
    v_user, v_company, greatest(v_today - 15, v_start), 'GITHUB INC',
    -999, 'expense_software', true, 'GitHub');
  insert into public.transactions (
    user_id, company_id, date, description,
    amount, category, is_business, merchant_name)
  values (
    v_user, v_company, greatest(v_today - 5, v_start), 'SJ BILJETT',
    -4500, 'expense_travel', true, 'SJ');
  insert into public.transactions (
    user_id, company_id, date, description,
    amount, category, is_business, invoice_id,
    journal_entry_id, merchant_name)
  values (
    v_user, v_company, greatest(v_today - 15, v_start), 'BJÖRK & PARTNER AB BETALNING F-2026001',
    18750, 'income_services', true, v_invoice_1,
    v_entry_2, 'Björk & Partner AB');
  insert into public.transactions (
    user_id, company_id, date, description,
    amount, category, is_business)
  values (
    v_user, v_company, greatest(v_today - 5, v_start), 'PRIVAT INSÄTTNING',
    5000, 'private', false);
  insert into public.transactions (
    user_id, company_id, date, description,
    amount, category, is_business)
  values (
    v_user, v_company, greatest(v_today - 5, v_start), 'SWISH BETALNING 0701234567',
    -350, 'uncategorized', null);
  insert into public.transactions (
    user_id, company_id, date, description,
    amount, category, is_business)
  values (
    v_user, v_company, v_today, 'INSÄTTNING BANKGIRO',
    1200, 'uncategorized', null) returning id into v_deposit;
  insert into public.transactions (
    user_id, company_id, date, description,
    amount, category, is_business)
  values (
    v_user, v_company, v_today, 'KORTBETALNING RESTAURANG',
    -680, 'uncategorized', null);

  -- deadlines
  insert into public.deadlines (
    user_id, company_id, title, due_date,
    deadline_type, priority, tax_deadline_type, tax_period,
    source, status, linked_report_type)
  values (
    v_user, v_company, 'Momsdeklaration Q1 ' || v_year, make_date(v_year,5,12),
    'tax', 'important', 'moms', '' || (v_year)::text || '-Q1',
    'system', 'upcoming', 'vat');
  insert into public.deadlines (
    user_id, company_id, title, due_date,
    deadline_type, priority, tax_deadline_type, tax_period,
    source, status)
  values (
    v_user, v_company, 'Inkomstdeklaration ' || (v_year-1), make_date(v_year,5,2),
    'tax', 'critical', 'inkomstdeklaration', '' || (v_year - 1)::text || '',
    'system', 'upcoming');

  -- suppliers
  insert into public.suppliers (
    user_id, company_id, name, supplier_type,
    org_number, vat_number, email, bankgiro,
    address_line1, postal_code, city, country,
    default_payment_terms)
  values (
    v_user, v_company, 'Demo Telekom AB', 'swedish_business',
    '5559000001', 'SE555900000101', 'demo+telekom@example.com', '5559-0001',
    'Demovägen 10', '111 22', 'Stockholm', 'SE',
    30) returning id into v_supplier_1;
  insert into public.suppliers (
    user_id, company_id, name, supplier_type,
    org_number, vat_number, bankgiro, address_line1,
    postal_code, city, country, default_payment_terms)
  values (
    v_user, v_company, 'Demokafé AB', 'swedish_business',
    '5559000002', 'SE555900000201', '5559-0002', 'Demovägen 11',
    '111 22', 'Stockholm', 'SE', 15) returning id into v_supplier_2;

  -- supplier_invoices
  insert into public.supplier_invoices (
    user_id, company_id, supplier_id, arrival_number,
    supplier_invoice_number, invoice_date, due_date, received_date,
    status, currency, subtotal, vat_amount,
    total, payment_reference, paid_at, paid_amount)
  values (
    v_user, v_company, v_supplier_1, 1,
    '4711-2026-03', greatest(v_today - 30, v_start), v_today, greatest(v_today - 30, v_start),
    'paid', 'SEK', 480, 120,
    600, '47112026031', greatest(v_today - 15, v_start), 600) returning id into v_bill_1;
  insert into public.supplier_invoices (
    user_id, company_id, supplier_id, arrival_number,
    supplier_invoice_number, invoice_date, due_date, received_date,
    status, currency, subtotal, vat_amount,
    total, paid_amount)
  values (
    v_user, v_company, v_supplier_2, 2,
    '88245', greatest(v_today - 5, v_start), v_today + 7, greatest(v_today - 5, v_start),
    'registered', 'SEK', 240, 28.80,
    268.80, 0) returning id into v_bill_2;

  -- supplier_invoice_items
  insert into public.supplier_invoice_items (
    supplier_invoice_id, description, quantity, unit_price,
    line_total, vat_rate, vat_amount, account_number)
  values (
    v_bill_1, 'Mobil + bredband — mars', 1, 480,
    480, 0.25, 120, '6212');
  insert into public.supplier_invoice_items (
    supplier_invoice_id, description, quantity, unit_price,
    line_total, vat_rate, vat_amount, account_number)
  values (
    v_bill_2, 'Kundmöte Demokafé (representation)', 1, 240,
    240, 0.12, 28.80, '5810');

  -- assets
  insert into public.assets (
    user_id, company_id, name, category,
    acquisition_date, acquisition_cost, salvage_value, useful_life_months,
    depreciation_method, bas_asset_account, bas_accumulated_account, bas_expense_account,
    notes)
  values (
    v_user, v_company, 'Demo-laptop', 'computer',
    (v_today - interval '18 months')::date, 35000, 0, 60,
    'linear', '1250', '1259', '7831',
    'Demo-tillgång — visar planenlig avskrivning över 5 år.');

  -- invoice_inbox_items
  insert into public.invoice_inbox_items (
    user_id, company_id, status, source,
    matched_supplier_id, extracted_data)
  values (
    v_user, v_company, 'received', 'upload',
    v_supplier_2, jsonb_build_object(
    'supplier', jsonb_build_object(
      'name', 'Demokafé AB'
    ),
    'invoice', jsonb_build_object(
      'invoiceNumber', 'INKOMMANDE-2026-001',
      'invoiceDate', greatest(v_today - 5, v_start),
      'dueDate', v_today + 7,
      'currency', 'SEK',
      'vatTreatment', 'reduced_12'
    ),
    'totals', jsonb_build_object(
      'subtotal', 240,
      'vat', 28.80,
      'total', 268.80
    ),
    'lineItems', jsonb_build_array(jsonb_build_object(
        'description', 'Kundmöte Demokafé (representation)',
        'quantity', 1,
        'unit', 'st',
        'unit_price', 240,
        'line_total', 240,
        'account_number', '5810',
        'vat_rate', 12,
        'vat_amount', 28.80
      ))
  )) returning id into v_inbox;

  -- pending_operations
  insert into public.pending_operations (
    user_id, company_id, operation_type, status,
    actor_type, risk_level, title, params,
    preview_data)
  values (
    v_user, v_company, 'create_supplier_invoice_from_inbox', 'pending',
    'agent_chat', 'low', 'Registrera leverantörsfaktura — Demokafé (representation, nytt underlag)', jsonb_build_object(
    'inbox_item_id', v_inbox,
    'supplier_id', v_supplier_2,
    'document_id', null,
    'supplier_invoice_number', 'INKOMMANDE-2026-001',
    'invoice_date', greatest(v_today - 5, v_start),
    'due_date', v_today + 7,
    'currency', 'SEK',
    'exchange_rate', null,
    'vat_treatment', 'reduced_12',
    'subtotal', 240,
    'vat_amount', 28.80,
    'total', 268.80,
    'notes', 'Representation – kundmöte (demo)',
    'items', jsonb_build_array(jsonb_build_object(
        'line_number', 1,
        'description', 'Kundmöte Demokafé (representation)',
        'quantity', 1,
        'unit', 'st',
        'unit_price', 240,
        'line_total', 240,
        'account_number', '5810',
        'vat_rate', 12,
        'vat_amount', 28.80
      ))
  ),
    jsonb_build_object(
    'preview_lines', jsonb_build_array(jsonb_build_object(
        'account', '5810',
        'description', 'Representation (12% moms, ≤ 75 SEK moms/pers)',
        'debit', 240,
        'credit', 0
      ), jsonb_build_object(
        'account', '2641',
        'description', 'Ingående moms',
        'debit', 28.80,
        'credit', 0
      ), jsonb_build_object(
        'account', '2440',
        'description', 'Leverantörsskulder',
        'debit', 0,
        'credit', 268.80
      ))
  ));
  insert into public.pending_operations (
    user_id, company_id, operation_type, status,
    actor_type, risk_level, title, params,
    preview_data)
  values (
    v_user, v_company, 'categorize_transaction', 'pending',
    'agent_chat', 'low', 'Bokför insättning — bankgiro', jsonb_build_object(
    'transaction_id', v_deposit,
    'category', 'income_services',
    'vat_treatment', 'standard_25'
  ),
    jsonb_build_object(
    'preview_lines', jsonb_build_array(jsonb_build_object(
        'account', '1930',
        'description', 'Företagskonto',
        'debit', 1200,
        'credit', 0
      ), jsonb_build_object(
        'account', '2611',
        'description', 'Utgående moms 25%',
        'debit', 0,
        'credit', 240
      ), jsonb_build_object(
        'account', '3001',
        'description', 'Försäljning 25% moms',
        'debit', 0,
        'credit', 960
      ))
  ));

  return jsonb_build_object('company_id',v_company,'seeded',true);
end $$;
revoke all on function public.seed_demo_workspace() from public,anon;
grant execute on function public.seed_demo_workspace() to authenticated;
