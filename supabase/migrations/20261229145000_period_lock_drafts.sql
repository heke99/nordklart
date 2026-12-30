-- F75. Serialize locks and voucher writes, including waiting transactions.
BEGIN;
CREATE FUNCTION public.check_drafts_before_lock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF ((OLD.locked_at IS NULL AND NEW.locked_at IS NOT NULL)
       OR (NOT OLD.is_closed AND NEW.is_closed))
     AND EXISTS (SELECT 1 FROM public.journal_entries WHERE fiscal_period_id = OLD.id AND status = 'draft') THEN
    RAISE EXCEPTION 'PERIOD_LOCK_HAS_DRAFTS';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.check_drafts_before_lock() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER check_drafts_before_lock BEFORE UPDATE OF locked_at, is_closed ON public.fiscal_periods
  FOR EACH ROW EXECUTE FUNCTION public.check_drafts_before_lock();
CREATE OR REPLACE FUNCTION public.validate_voucher_date() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  blocked boolean;
BEGIN
  SELECT is_closed OR locked_at IS NOT NULL INTO blocked FROM public.fiscal_periods
    WHERE id = NEW.fiscal_period_id AND company_id = NEW.company_id
      AND NEW.entry_date BETWEEN period_start AND period_end
    FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ENTRY_OUTSIDE_PERIOD';
  END IF;
  IF blocked THEN
    RAISE EXCEPTION 'Cannot write to locked/closed fiscal period';
  END IF;
  RETURN NEW;
END;
$$;
COMMIT;
