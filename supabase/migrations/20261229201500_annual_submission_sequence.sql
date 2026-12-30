begin;
-- Bolagsverket numbers events per organization. Keep the latest accepted
-- number per submission so another filing cannot suppress this one's events.
-- Historical events were not stored. Do not invent a sequence from timestamps.
alter table public.arsredovisning_submissions
  add column last_handelse_nr bigint
  check (last_handelse_nr between 0 and 9007199254740991);
notify pgrst, 'reload schema';
commit;
