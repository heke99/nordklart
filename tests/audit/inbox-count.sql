-- Minimal standalone schema for tests/audit/inbox-count.ts. Use a new empty database.
create table document_attachments (
  id integer primary key,
  company_id text not null,
  is_current_version boolean not null default true,
  journal_entry_id integer
);
create table invoice_inbox_items (
  id integer generated always as identity primary key,
  company_id text not null,
  document_id integer references document_attachments(id),
  created_supplier_invoice_id integer,
  created_journal_entry_id integer,
  matched_transaction_id integer
);
insert into document_attachments (id, company_id) select i, 'a' from generate_series(1,1007) i;
insert into document_attachments (id, company_id) values (1008,'b');
update document_attachments set is_current_version = false where id=1002;
update document_attachments set journal_entry_id = 1 where id=1003;
insert into invoice_inbox_items(company_id,document_id)
select 'a', i from generate_series(1,1006) i;
update invoice_inbox_items set created_supplier_invoice_id=1 where document_id=1004;
update invoice_inbox_items set created_journal_entry_id=1 where document_id=1005;
update invoice_inbox_items set matched_transaction_id=1 where document_id=1006;
insert into invoice_inbox_items(company_id,document_id) values
  ('a',1),('a',1),('a',null),('b',1007),('b',1008),('a',1008);
