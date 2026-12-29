-- Keep RLS in force. The locked source row supplies both sides of the draft.
-- An update failure rolls back the header and both lines as well.
create or replace function public.create_skattekonto_draft(
  p_company_id uuid, p_user_id uuid, p_transaction_id uuid, p_period_id uuid,
  p_expected_date date, p_expected_text text, p_expected_amount numeric,
  p_counter_account text, p_counter_label text, p_series text
) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp
as $$
declare
  tx public.skattekonto_transactions%rowtype;
  entry public.journal_entries%rowtype;
  lines jsonb;
  tax_account_id uuid;
  counter_id uuid;
  amount numeric;
begin
  if auth.uid() is distinct from p_user_id or not public.user_can_write_company(p_company_id) then
    raise exception 'Skattekonto write permission required' using errcode = '42501';
  end if;
  perform 1 from public.fiscal_periods where company_id = p_company_id and id = p_period_id
    and not is_closed and locked_at is null and p_expected_date between period_start and period_end
    for update;
  if not found then raise exception 'PERIOD_LOCKED'; end if;

  select * into strict tx from public.skattekonto_transactions
    where company_id = p_company_id and id = p_transaction_id for update;
  if tx.journal_entry_id is not null then raise exception 'ALREADY_BOOKED'; end if;
  if tx.transaktionsdatum is distinct from p_expected_date or tx.transaktionstext is distinct from p_expected_text
    or tx.belopp_skatteverket is distinct from p_expected_amount then
    raise exception 'SKATTEKONTO_TRANSACTION_CHANGED';
  end if;
  amount := abs(tx.belopp_skatteverket);
  if amount <= 0 or amount <> round(amount, 2) or p_counter_account = '1630' then
    raise exception 'Invalid skattekonto amount or counter account' using errcode = '22023';
  end if;
  select id into strict tax_account_id from public.chart_of_accounts
    where company_id = p_company_id and account_number = '1630';
  select id into strict counter_id from public.chart_of_accounts
    where company_id = p_company_id and account_number = p_counter_account;

  insert into public.journal_entries(company_id, user_id, fiscal_period_id, voucher_series, voucher_number,
    entry_date, description, source_type, source_id, notes, status)
  values (p_company_id, p_user_id, p_period_id, p_series, 0, tx.transaktionsdatum,
    'Skattekonto: ' || tx.transaktionstext, 'system', tx.id,
    'Genererad från skattekonto-synk. Skatteverket-id: ' || coalesce(tx.transaktionsidentitet::text,'–'), 'draft')
  returning * into entry;

  insert into public.journal_entry_lines(journal_entry_id, account_number, account_id, debit_amount,
    credit_amount, currency, line_description, sort_order)
  values
    (entry.id, '1630', tax_account_id, greatest(tx.belopp_skatteverket, 0),
      greatest(-tx.belopp_skatteverket, 0), 'SEK', tx.transaktionstext, (tx.belopp_skatteverket < 0)::int),
    (entry.id, p_counter_account, counter_id, greatest(-tx.belopp_skatteverket, 0),
      greatest(tx.belopp_skatteverket, 0), 'SEK', p_counter_label, (tx.belopp_skatteverket > 0)::int);

  select jsonb_agg(to_jsonb(l) order by l.sort_order) into lines
    from public.journal_entry_lines l where journal_entry_id = entry.id
    having count(*) = 2 and sum(debit_amount) = amount and sum(credit_amount) = amount;
  if lines is null then raise exception 'Unbalanced skattekonto draft'; end if;
  update public.skattekonto_transactions set journal_entry_id = entry.id
    where company_id = p_company_id and id = tx.id and journal_entry_id is null;
  if not found then raise exception 'ALREADY_BOOKED'; end if;
  return to_jsonb(entry) || jsonb_build_object('lines', lines);
end
$$;

revoke all on function public.create_skattekonto_draft(uuid,uuid,uuid,uuid,date,text,numeric,text,text,text)
  from public, anon, service_role;
grant execute on function public.create_skattekonto_draft(uuid,uuid,uuid,uuid,date,text,numeric,text,text,text)
  to authenticated;
