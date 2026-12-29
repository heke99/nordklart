-- PostgreSQL applies equivalent BEFORE triggers alphabetically. Check the
-- company relationship first so mismatched payments retain their specific
-- diagnostic. Financing must still lock the invoice before bank allocation.
alter trigger check_invoice_payment_financing on public.invoice_payments
  rename to enforce_payment_financing;
