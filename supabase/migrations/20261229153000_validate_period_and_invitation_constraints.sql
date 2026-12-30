-- Validate existing rows without rewriting or removing historical data.
-- On a conflicting row, stop the migration for manual reconciliation.
ALTER TABLE public.fiscal_periods VALIDATE CONSTRAINT fiscal_period_end_last_of_month;
ALTER TABLE public.company_invitations VALIDATE CONSTRAINT company_invitations_role_check;
