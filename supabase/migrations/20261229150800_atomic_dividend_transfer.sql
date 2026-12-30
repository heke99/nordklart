CREATE OR REPLACE FUNCTION public.book_dividend_decision_with_transfer(
  p_company_id uuid,
  p_dividend_proposal_id uuid,
  p_decision_date date,
  p_decided_amount numeric,
  p_payment_date date,
  p_deviation_reason text,
  p_draft_entry_id uuid,
  p_user_id uuid,
  p_transfer_net numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_period public.fiscal_periods%ROWTYPE;
BEGIN
  -- The existing decision RPC checks the remaining 2099 balance and the
  -- exact disposition lines. Any rejection also rolls back this voucher.
  IF p_transfer_net IS NULL OR abs(round(p_transfer_net,2)) < 0.01 THEN
    RAISE EXCEPTION 'DIVIDEND_PRIOR_RESULT_NOT_TRANSFERRED' USING ERRCODE = '55000';
  END IF;
  PERFORM 1 FROM public.dividend_proposals
    WHERE id = p_dividend_proposal_id AND company_id = p_company_id FOR UPDATE;
  SELECT fp.* INTO STRICT v_period
    FROM public.fiscal_periods fp JOIN public.journal_entries je ON je.fiscal_period_id = fp.id
    WHERE je.id = p_draft_entry_id AND je.company_id = p_company_id AND fp.company_id = p_company_id
      AND je.status = 'draft' AND je.source_type = 'dividend_decision'
    FOR UPDATE OF fp, je;
  PERFORM public.__ye_post_entry(
    p_company_id, p_user_id, v_period.id, v_period.period_start,
    'Omföring av föregående års resultat', 'result_appropriation', 'A',
    jsonb_build_array(
      jsonb_build_object('account_number','2099','debit_amount',greatest(p_transfer_net,0),'credit_amount',greatest(-p_transfer_net,0)),
      jsonb_build_object('account_number','2098','debit_amount',greatest(-p_transfer_net,0),'credit_amount',greatest(p_transfer_net,0))
    ), NULL);
  RETURN public.book_dividend_decision(
    p_company_id, p_dividend_proposal_id, p_decision_date, p_decided_amount,
    p_payment_date, p_deviation_reason, p_draft_entry_id, p_user_id);
END;
$$;

REVOKE ALL ON FUNCTION public.book_dividend_decision_with_transfer(uuid, uuid, date, numeric, date, text, uuid, uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.book_dividend_decision_with_transfer(uuid, uuid, date, numeric, date, text, uuid, uuid, numeric) TO service_role;
