export const MAX_TRIAL_DAYS = 730

export function validTrialDays(days: number) {
  return Number.isInteger(days) && days >= 0 && days <= MAX_TRIAL_DAYS
}

// A delayed provider event can leave the status unchanged across a boundary.
// Match the base time limits used by the entitlement resolver. A null end is
// unbounded. Only trialing rows use trial_ends_at, never a later paid period.
export type AddonBasePeriod = {
  status: string
  starts_at: string
  current_period_end: string | null
  trial_ends_at: string | null
}

export function allowsAddonPurchase(base: AddonBasePeriod, now = Date.now()) {
  return (base.status === 'active' || base.status === 'trialing')
    && Date.parse(base.starts_at) <= now
    && (base.current_period_end == null || Date.parse(base.current_period_end) > now)
    && (base.status !== 'trialing' || base.trial_ends_at == null || Date.parse(base.trial_ends_at) > now)
}

export function addonPeriodEnd(base: AddonBasePeriod) {
  const limits = [base.current_period_end, base.status === 'trialing' ? base.trial_ends_at : null]
    .filter((value): value is string => value != null)
    .map(value => Date.parse(value))
  return limits.length ? Math.min(...limits) : undefined
}

// Stripe takes whole Unix seconds and requires at least 30 minutes at creation.
// Existing sessions may be resumed with less time left until their own expiry.
export function addonWindowTooShort(endMs: number | undefined, now = Date.now()) {
  return endMs != null && Math.floor(endMs / 1000) < Math.ceil(now / 1000) + 30 * 60
}

export const ADDON_SHORT_WINDOW_MESSAGE = 'En ny betalningslänk för tillägget måste gälla i minst 30 minuter. Försök igen när nästa period för basabonnemanget visas på faktureringssidan. Kontakta Nordklart om abonnemanget inte förnyas.'
