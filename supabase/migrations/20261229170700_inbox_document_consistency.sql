-- Keep both document pointers in the writer's transaction. Conditional writes
-- stop recursive updates, and conflicting links fail rather than being stolen.
create or replace function public.sync_inbox_transaction_document()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op='UPDATE' and old.matched_transaction_id is not null and old.document_id is not null
     and (old.matched_transaction_id, old.document_id) is distinct from (new.matched_transaction_id,new.document_id) then
    update public.transactions set document_id=null
      where company_id=old.company_id and id=old.matched_transaction_id and document_id=old.document_id;
  end if;
  if new.matched_transaction_id is not null and new.document_id is not null then
    update public.transactions set document_id=new.document_id
      where company_id=new.company_id and id=new.matched_transaction_id and document_id is null;
    if not exists (select 1 from public.transactions where company_id=new.company_id
        and id=new.matched_transaction_id and document_id=new.document_id) then
      raise exception 'DOCUMENT_LINK_CONFLICT' using errcode='23505';
    end if;
  end if;
  return new;
end;
$$;
create trigger sync_inbox_transaction_document after insert or update of matched_transaction_id,document_id
  on public.invoice_inbox_items for each row execute function public.sync_inbox_transaction_document();

create or replace function public.sync_transaction_inbox_document()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op='UPDATE' and old.document_id is distinct from new.document_id then
    update public.invoice_inbox_items set matched_transaction_id=null
      where company_id=old.company_id and document_id=old.document_id and matched_transaction_id=old.id;
  end if;
  if new.document_id is not null then
    perform 1 from public.invoice_inbox_items
      where company_id=new.company_id and document_id=new.document_id for update;
    if exists (select 1 from public.invoice_inbox_items
      where company_id=new.company_id and document_id=new.document_id and matched_transaction_id<>new.id) then
      raise exception 'DOCUMENT_LINK_CONFLICT' using errcode='23505';
    end if;
    update public.invoice_inbox_items set matched_transaction_id=new.id
      where company_id=new.company_id and document_id=new.document_id and matched_transaction_id is null
        and created_supplier_invoice_id is null and created_journal_entry_id is null;
  end if;
  return new;
end;
$$;
create trigger sync_transaction_inbox_document after insert or update of document_id
  on public.transactions for each row execute function public.sync_transaction_inbox_document();

insert into public.processing_event_types(event_type)
  values ('DocumentExtractionOverridden'),('TransactionDocumentAttached'),('TransactionDocumentDetached'),('TransactionDocumentReplaced')
  on conflict do nothing;

-- processing_history is append-only and has no end-user INSERT policy. Only
-- the trigger writes these fixed event types and identifiers, never OCR text.
create or replace function public.log_inbox_document_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor_data jsonb := case when auth.uid() is null then jsonb_build_object('type','system')
    else jsonb_build_object('type','user','id',auth.uid()) end;
begin
  if tg_table_name='invoice_inbox_items' then
    if new.extracted_data is distinct from old.extracted_data then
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
create trigger log_inbox_extraction_change before update of extracted_data on public.invoice_inbox_items
  for each row execute function public.log_inbox_document_change();
create trigger log_transaction_document_change after update of document_id on public.transactions
  for each row execute function public.log_inbox_document_change();
