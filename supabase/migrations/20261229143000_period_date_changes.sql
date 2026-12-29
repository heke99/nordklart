-- F71. Date edits and posting serialize on the same fiscal_periods row.
BEGIN;
CREATE FUNCTION public.validate_period_date_edit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  previous_end date;
  next_start date;
BEGIN
  IF (NEW.period_start, NEW.period_end) IS NOT DISTINCT FROM (OLD.period_start, OLD.period_end) THEN
    RETURN NEW;
  END IF;
  IF OLD.locked_at IS NOT NULL OR OLD.is_closed OR OLD.ledger_locked OR EXISTS (
    SELECT 1 FROM public.journal_entries WHERE fiscal_period_id = OLD.id
  ) THEN
    RAISE EXCEPTION 'PERIOD_HAS_ENTRIES_OR_LOCK';
  END IF;
  SELECT max(period_end) FILTER (WHERE period_start < OLD.period_start),
         min(period_start) FILTER (WHERE period_start > OLD.period_start)
    INTO previous_end, next_start
    FROM public.fiscal_periods WHERE company_id = OLD.company_id AND id <> OLD.id;
  IF previous_end + 1 <> NEW.period_start OR next_start - 1 <> NEW.period_end THEN
    RAISE EXCEPTION 'PERIOD_GAP';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.validate_period_date_edit() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER validate_period_date_edit BEFORE UPDATE OF period_start, period_end ON public.fiscal_periods
  FOR EACH ROW EXECUTE FUNCTION public.validate_period_date_edit();

CREATE FUNCTION public.validate_voucher_date() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM public.fiscal_periods
    WHERE id = NEW.fiscal_period_id AND company_id = NEW.company_id
      AND NEW.entry_date BETWEEN period_start AND period_end
    FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ENTRY_OUTSIDE_PERIOD';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.validate_voucher_date() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER validate_voucher_date BEFORE INSERT OR UPDATE OF entry_date, fiscal_period_id, status
  ON public.journal_entries FOR EACH ROW WHEN (NEW.status IN ('draft','posted'))
  EXECUTE FUNCTION public.validate_voucher_date();
COMMIT;
