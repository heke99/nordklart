-- An edit is a new proposal. Never thaw the old params or the old preview.
ALTER TABLE public.pending_operations DROP CONSTRAINT pending_operations_status_check;
ALTER TABLE public.pending_operations ADD CONSTRAINT pending_operations_status_check
  CHECK (status IN ('pending', 'committing', 'committed', 'rejected', 'superseded', 'failed'));

CREATE FUNCTION public.protect_resolved_proposal() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'A superseded or failed proposal is a historical record' USING ERRCODE = '23514';
END;
$$;
REVOKE ALL ON FUNCTION public.protect_resolved_proposal() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER protect_resolved_proposal BEFORE UPDATE OR DELETE ON public.pending_operations
  FOR EACH ROW WHEN (OLD.status IN ('superseded', 'failed')) EXECUTE FUNCTION public.protect_resolved_proposal();

-- Only the server may supply the recomputed preview. Verify write access and
-- lock both the source and the transaction before creating the successor.
CREATE FUNCTION public.replace_pending_category(
  p_company_id uuid, p_user_id uuid, p_id uuid, p_params jsonb, p_preview jsonb, p_tx_updated_at timestamptz
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  original public.pending_operations%ROWTYPE;
  replacement public.pending_operations%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.resolve_company_access_for_user(p_user_id, p_company_id) WHERE can_write) THEN
    RAISE EXCEPTION 'Write access required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO original FROM public.pending_operations
    WHERE id = p_id AND company_id = p_company_id AND status = 'pending'
      AND operation_type = 'categorize_transaction' FOR UPDATE;
  IF NOT FOUND OR (original.params->>'transaction_id') IS DISTINCT FROM (p_params->>'transaction_id') THEN
    RAISE EXCEPTION 'Proposal is no longer editable' USING ERRCODE = 'P0002';
  END IF;
  PERFORM 1 FROM public.transactions WHERE id = (p_params->>'transaction_id')::uuid
    AND company_id = p_company_id AND journal_entry_id IS NULL AND updated_at IS NOT DISTINCT FROM p_tx_updated_at
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction changed' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.pending_operations (company_id, user_id, operation_type, title, params, preview_data,
    status, actor_type, actor_id, actor_label, risk_level, agent_metadata)
  VALUES (p_company_id, p_user_id, original.operation_type, original.title, p_params, p_preview,
    'pending', original.actor_type, original.actor_id, original.actor_label, original.risk_level,
    coalesce(original.agent_metadata, '{}'::jsonb) || jsonb_build_object('replaces', p_id, 'edited_by', p_user_id))
  RETURNING * INTO replacement;
  UPDATE public.pending_operations SET status = 'superseded', resolved_at = now(),
    result_data = jsonb_build_object('replaced_by', replacement.id, 'edited_by', p_user_id)
    WHERE id = p_id AND company_id = p_company_id;
  RETURN to_jsonb(replacement);
END;
$$;
REVOKE ALL ON FUNCTION public.replace_pending_category(uuid,uuid,uuid,jsonb,jsonb,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_pending_category(uuid,uuid,uuid,jsonb,jsonb,timestamptz) TO service_role;

-- A lost response after a customer/supplier insert must not create another
-- record on retry. Historical rows and ordinary creation paths use NULL.
ALTER TABLE public.customers ADD COLUMN source_pending_operation_id uuid;
ALTER TABLE public.suppliers ADD COLUMN source_pending_operation_id uuid;
CREATE UNIQUE INDEX customers_pending_operation_key ON public.customers(company_id, source_pending_operation_id)
  WHERE source_pending_operation_id IS NOT NULL;
CREATE UNIQUE INDEX suppliers_pending_operation_key ON public.suppliers(company_id, source_pending_operation_id)
  WHERE source_pending_operation_id IS NOT NULL;
