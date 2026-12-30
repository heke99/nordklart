begin read only;
set local statement_timeout='5s';
select left(version,14) migration, applied_at at time zone 'UTC' as applied_utc, source
from public.nordklart_schema_migrations
where left(version,14) in ('20260925131001','20260925142001','20260927100000','20260927110000','20260927120000')
order by applied_at;
commit;
