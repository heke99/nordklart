-- A sale removes the receivable on the voucher date, not retrospectively.
-- A pledge leaves it on the balance sheet. Preserve the existing access
-- checks and the independently maintained supplier projection.
do $migration$
declare
  definition text := pg_get_functiondef('public.historical_open_items_at(uuid,date)'::regprocedure);
  anchor text := 'when i.written_off_at is not null';
begin
  if strpos(definition,anchor)=0 then raise exception 'Unexpected historical open item projection'; end if;
  execute replace(definition,anchor,$rule$when exists (
          select 1 from public.invoice_financing_applications fa
          join public.invoice_financing_settlements fs
            on fs.company_id=fa.company_id and fs.application_id=fa.id
          join public.journal_entries je on je.id=fs.journal_entry_id and je.company_id=fa.company_id
          where fa.company_id=i.company_id and fa.invoice_id=i.id and not fs.recourse
            and fa.status in ('paid_out','settled') and je.entry_date <= p_as_of_date
        ) then 0::numeric
        $rule$ || anchor);
end $migration$;
