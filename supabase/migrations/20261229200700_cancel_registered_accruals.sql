-- F106. An unpaid supplier cancellation also undoes posted releases.
CREATE OR REPLACE FUNCTION public.cancel_registered_supplier_invoice(
  p_company_id uuid, p_actor_user_id uuid, p_invoice_id uuid, p_registration_id uuid
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_invoice public.supplier_invoices%ROWTYPE;
  v_storno uuid;
  v_schedule_id uuid;
  v_entry_id uuid;
  v_status text;
BEGIN
  PERFORM public.require_service_role();
  SELECT * INTO STRICT v_invoice FROM public.supplier_invoices WHERE company_id = p_company_id
    AND id = p_invoice_id AND registration_journal_entry_id = p_registration_id
    AND status = 'registered' AND NOT is_credit_note AND paid_amount = 0
    AND payment_journal_entry_id IS NULL AND transaction_id IS NULL FOR UPDATE;
  IF EXISTS (SELECT FROM public.supplier_invoice_payments WHERE company_id = p_company_id AND supplier_invoice_id = p_invoice_id)
     OR EXISTS (SELECT FROM public.supplier_invoices WHERE company_id = p_company_id AND credited_invoice_id = p_invoice_id AND status <> 'reversed')
     OR NOT EXISTS (SELECT FROM public.journal_entries WHERE company_id = p_company_id AND id = p_registration_id
                    AND source_type = 'supplier_invoice_registered' AND source_id = p_invoice_id AND status = 'posted') THEN
    RAISE EXCEPTION 'SUPPLIER_INVOICE_NOT_CANCELLABLE' USING ERRCODE = '23514';
  END IF;
  -- Keep cancellation and all dissolution reversals in one transaction.
  -- Lock months in the same order as the credit service (pending first).
  -- A monthly worker losing its pending -> posted claim reverses its own JE.
  FOR v_schedule_id IN
    SELECT id FROM public.accrual_schedules WHERE company_id = p_company_id
      AND supplier_invoice_id = p_invoice_id AND status <> 'cancelled'
    ORDER BY id FOR UPDATE
  LOOP
    UPDATE public.accrual_schedule_installments SET status = 'cancelled'
      WHERE schedule_id = v_schedule_id AND company_id = p_company_id AND status = 'pending';

    -- A final dissolution voucher can cover multiple months.
    FOR v_entry_id IN
      SELECT DISTINCT journal_entry_id FROM public.accrual_schedule_installments
        WHERE schedule_id = v_schedule_id AND company_id = p_company_id AND status = 'posted'
      ORDER BY journal_entry_id
    LOOP
      SELECT status INTO STRICT v_status FROM public.journal_entries
        WHERE id = v_entry_id AND company_id = p_company_id
          AND source_type = 'accrual' AND source_id = v_schedule_id FOR UPDATE;
      IF v_status <> 'reversed' THEN
        PERFORM public.__reverse_settlement_source(p_company_id, p_actor_user_id, v_entry_id);
      END IF;
    END LOOP;

    UPDATE public.accrual_schedules SET status = 'cancelled'
      WHERE id = v_schedule_id AND company_id = p_company_id;
  END LOOP;

  -- reverse_journal_entry_v2 checks actor membership, period locks and balance.
  v_storno := public.__reverse_settlement_source(p_company_id, p_actor_user_id, p_registration_id);
  UPDATE public.supplier_invoices SET status = 'reversed', reversed_at = now(), remaining_amount = 0
    WHERE id = v_invoice.id AND company_id = p_company_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'SUPPLIER_INVOICE_CHANGED'; END IF;
  RETURN v_storno;
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_registered_supplier_invoice(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_registered_supplier_invoice(uuid, uuid, uuid, uuid) TO service_role;
