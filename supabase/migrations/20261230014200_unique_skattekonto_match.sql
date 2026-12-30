-- Match the existing one-voucher-per-transaction UI contract even when
-- two requests pass their application checks before either write commits.
-- Never choose a winner among existing duplicates: stop for reconciliation.
CREATE UNIQUE INDEX skattekonto_transactions_company_voucher_unique
  ON public.skattekonto_transactions (company_id, journal_entry_id)
  WHERE journal_entry_id IS NOT NULL;
