-- Existing rates have unknown provenance. Do not relabel historic invoices.
ALTER TABLE public.supplier_invoices
  ADD COLUMN exchange_rate_source text
  CHECK (exchange_rate_source IN ('manual', 'riksbanken'));
