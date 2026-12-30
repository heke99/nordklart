-- Tax settings accepts a nullable monthly amount in SEK. Zero is distinct from unknown.
ALTER TABLE public.company_settings
  ADD COLUMN IF NOT EXISTS preliminary_tax_monthly numeric(14,2)
  CHECK (preliminary_tax_monthly >= 0);
