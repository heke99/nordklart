-- A successful recovery can return the exact JSON already stored on the
-- failed item. Log this transition once, atomically with the status update.
create or replace function public.log_inbox_document_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor_data jsonb := case when auth.uid() is null then jsonb_build_object('type','system')
    else jsonb_build_object('type','user','id',auth.uid()) end;
begin
  if tg_table_name='invoice_inbox_items' then
    if new.extracted_data is distinct from old.extracted_data
       or (old.status = 'error' and new.status = 'received' and new.extracted_data is not null) then
      new.correlation_id:=coalesce(old.correlation_id,gen_random_uuid());
      insert into public.processing_history(company_id,correlation_id,aggregate_type,aggregate_id,event_type,payload,actor,occurred_at)
        values(new.company_id,new.correlation_id,'Document',coalesce(new.document_id,new.id),'DocumentExtractionOverridden',
          jsonb_build_object('inbox_item_id',new.id,'matched_supplier_id',new.matched_supplier_id),actor_data,now());
    end if;
  elsif old.document_id is distinct from new.document_id then
    insert into public.processing_history(company_id,correlation_id,aggregate_type,aggregate_id,event_type,payload,actor,occurred_at)
      values(new.company_id,new.id,'BankTransaction',new.id,
        case when old.document_id is null then 'TransactionDocumentAttached'
             when new.document_id is null then 'TransactionDocumentDetached' else 'TransactionDocumentReplaced' end,
        jsonb_build_object('transaction_id',new.id,'previous_document_id',old.document_id,'new_document_id',new.document_id),
        actor_data,now());
  end if;
  return new;
end;
$$;
revoke all on function public.log_inbox_document_change() from public,anon,authenticated;
