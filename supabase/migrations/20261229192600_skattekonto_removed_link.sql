-- ON DELETE SET NULL removes the only connection to a deleted draft.
-- Leave older unlinked rows untouched. Their prior state cannot be inferred.
ALTER TABLE public.skattekonto_transactions
  ADD COLUMN journal_link_removed_at timestamptz;

CREATE FUNCTION public.remember_removed_tax_account_link()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF NEW.journal_entry_id IS NOT NULL THEN
    NEW.journal_link_removed_at := NULL;
  ELSIF OLD.journal_entry_id IS NOT NULL THEN
    NEW.journal_link_removed_at := now();
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.remember_removed_tax_account_link() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER remember_removed_tax_account_link
BEFORE UPDATE OF journal_entry_id ON public.skattekonto_transactions
FOR EACH ROW EXECUTE FUNCTION public.remember_removed_tax_account_link();
