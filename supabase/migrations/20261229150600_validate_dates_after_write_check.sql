-- F71. Run after PostgreSQL accepts the row, still inside this transaction.
-- The period lock and date check remain atomic with the voucher write.
BEGIN;
DROP TRIGGER validate_voucher_date ON public.journal_entries;
CREATE TRIGGER validate_voucher_date AFTER INSERT OR UPDATE OF entry_date, fiscal_period_id, status
  ON public.journal_entries FOR EACH ROW WHEN (NEW.status IN ('draft','posted'))
  EXECUTE FUNCTION public.validate_voucher_date();
COMMIT;
