-- Defaults are copied at employee creation. Do not recalculate existing contracts.
-- Payroll voucher series already lives under salary_payment in the per-source map.
ALTER TABLE public.company_settings
  ADD COLUMN salary_vacation_rule text NOT NULL DEFAULT 'procentregeln'
    CHECK (salary_vacation_rule IN ('procentregeln','sammaloneregeln','none')),
  ADD COLUMN salary_semestertillagg_rate numeric NOT NULL DEFAULT 0.0043
    CHECK (salary_semestertillagg_rate IN (0.0043, 0.008));

NOTIFY pgrst, 'reload schema';
