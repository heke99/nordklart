ALTER TABLE public.arsredovisning_narratives
  ADD COLUMN framework_assessment jsonb,
  ADD COLUMN report_framework text CHECK (report_framework IN ('k2', 'k3')),
  ADD COLUMN framework_version text CHECK (framework_version IN ('previous', 'new'));
