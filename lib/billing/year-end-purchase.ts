type YearEndPurchase = {
  status: string
  permanent_access: boolean
  access_starts_at: string | null
  access_expires_at: string | null
  access_revoked_at: string | null
}

export function expiredYearEndPurchase(row: YearEndPurchase, now = Date.now()) {
  return !row.permanent_access && !!row.access_expires_at && Date.parse(row.access_expires_at) <= now
}

export function activeYearEndPurchase(row: YearEndPurchase, now = Date.now()) {
  return ['paid', 'active', 'fulfilled'].includes(row.status) &&
    !row.access_revoked_at &&
    (!row.access_starts_at || Date.parse(row.access_starts_at) <= now) &&
    !expiredYearEndPurchase(row, now)
}
