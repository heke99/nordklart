ALTER TABLE public.arsredovisning_narratives
  ADD COLUMN turnover_comment text CHECK (char_length(turnover_comment) <= 4000);
