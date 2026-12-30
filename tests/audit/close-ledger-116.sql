-- Compare the July 30 function's ledger inputs at preview and failure.
-- Only counts leave the DB. No balance or journal identifier is returned.
WITH candidates AS (
 SELECT r.company_id,r.fiscal_period_id,r.started_at,p.generated_at,p.ledger_hash,
   count(*) OVER(PARTITION BY r.id) matches
 FROM public.year_end_runs r JOIN public.year_end_previews p
 ON p.company_id=r.company_id AND p.fiscal_period_id=r.fiscal_period_id
 AND p.generated_at<=r.started_at AND p.expires_at>r.started_at
 WHERE r.error_code='YE_NOT_READY'
), replay AS (
 SELECT cut.label, stats.* FROM candidates c
 CROSS JOIN LATERAL (VALUES ('preview',c.generated_at),('stop',c.started_at)) cut(label,t)
 CROSS JOIN LATERAL (
   SELECT count(j.id)>0 AS nonempty,
     count(*) FILTER(WHERE j.updated_at>cut.t)=0 AS unchanged,
     c.ledger_hash=md5(concat_ws('|',c.company_id::text,c.fiscal_period_id::text,
       coalesce(string_agg(concat_ws(':',j.id::text,j.status,j.entry_date::text,
         j.voucher_series,j.voucher_number::text,l.account_number,l.debit_amount::text,
         l.credit_amount::text),'|' ORDER BY j.id,l.sort_order,l.id),'empty'))) AS exact_match
   FROM public.journal_entries j LEFT JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id
   WHERE j.company_id=c.company_id AND j.fiscal_period_id=c.fiscal_period_id
     AND j.status IN ('posted','reversed','draft') AND j.created_at<=cut.t
 ) stats WHERE c.matches=1
)
SELECT label,count(*) cases,count(*) FILTER(WHERE nonempty AND exact_match) AS matched_nonempty_ledger,
 count(*) FILTER(WHERE unchanged) AS without_later_entry_edits FROM replay GROUP BY label ORDER BY label;
