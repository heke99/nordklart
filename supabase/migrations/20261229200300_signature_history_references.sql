-- Cover both history references independently of the company/period lookup.
CREATE INDEX annual_report_signature_history_prior_version_idx
  ON public.annual_report_signature_history (prior_version_id);
CREATE INDEX annual_report_signature_history_new_draft_event_idx
  ON public.annual_report_signature_history (new_draft_event_id);
