-- Existing customer records inherit the historical 30-day default.
ALTER TABLE public.customers
  ADD COLUMN address_line2 text,
  ADD COLUMN default_payment_terms integer NOT NULL DEFAULT 30 CHECK (default_payment_terms >= 0),
  ADD COLUMN vat_number_validated boolean GENERATED ALWAYS AS
    (NULLIF(btrim(vat_number), '') IS NOT NULL AND vat_number_validated_at IS NOT NULL) STORED;

-- A successful lookup belongs to one number. Invalidate it on changes unless
-- the same statement also supplies a fresh VIES result (v1 and explicit validation).
CREATE FUNCTION public.reset_changed_customer_vat_validation()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.vat_number IS DISTINCT FROM OLD.vat_number
     AND NEW.vat_number_validated_at IS NOT DISTINCT FROM OLD.vat_number_validated_at THEN
    NEW.vat_number_validated_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER reset_changed_customer_vat_validation
BEFORE UPDATE OF vat_number ON public.customers
FOR EACH ROW EXECUTE FUNCTION public.reset_changed_customer_vat_validation();

-- No rewrite of old totals. NULL retains the legacy invoice fallback.
ALTER TABLE public.invoices ADD COLUMN ore_rounding boolean;
ALTER TABLE public.company_settings
  ADD COLUMN bank_name text,
  ADD COLUMN clearing_number text,
  ADD COLUMN account_number text,
  ADD COLUMN invoice_default_notes text,
  ADD COLUMN default_our_reference text;
NOTIFY pgrst, 'reload schema';
