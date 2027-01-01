export type YearEndPurchase = {
  status: string
  permanent_access: boolean | null
  access_starts_at: string | null
  access_expires_at: string | null
  access_revoked_at: string | null
  revocation_reason?: string | null
  paid_at: string | null
}

export type PeriodPurchase = YearEndPurchase & { id: string; fiscal_period_id: string | null }

export function expiredYearEndPurchase(row: Pick<YearEndPurchase, 'permanent_access' | 'access_expires_at'>, now = Date.now()) {
  return !row.permanent_access && !!row.access_expires_at && Date.parse(row.access_expires_at) <= now
}

// Mirror the purchase branch of the fiscal-period RPC. A payment alone
// never establishes a company role or permission to write.
export function activeYearEndPurchase(row: YearEndPurchase, now = Date.now()) {
  return ['paid', 'active', 'fulfilled'].includes(row.status) &&
    row.paid_at !== null && Number.isFinite(Date.parse(row.paid_at)) &&
    row.access_revoked_at === null &&
    (row.access_starts_at === null || Date.parse(row.access_starts_at) <= now) &&
    (row.permanent_access === true || row.access_expires_at === null || Date.parse(row.access_expires_at) > now)
}

// Like buildArsredovisningData, prefer the saved choice for the fiscal year.
// The left join is scoped to the same company and can return at most one row.
export function purchaseFramework(rows: unknown, companyDefault: unknown): 'k2' | 'k3' | null | 'unavailable' {
  if (!Array.isArray(rows) || rows.length > 1) return 'unavailable'
  const saved = rows.length ? rows[0]?.report_framework : null
  const choice = saved === null ? companyDefault : saved
  if (choice === 'k2' || choice === 'k3') return choice
  return saved === null && companyDefault == null ? null : 'unavailable'
}

export const annualReportScope =
  'För aktiebolag prövas rätten att använda K2 för varje räkenskapsår. K3 kan låsas som PDF för mindre fristående privata aktiebolag som klarar samtliga kontroller. Övriga K3-rapporter färdigställs externt. Årsredovisningen lämnas in utanför Nordklart. ' +
  'Vid likvidation ger Nordklart endast utkast. Färdigställ årsredovisningen med likvidatorn utanför Nordklart.'

export function yearEndDescription(entity?: string | null) {
  if (entity === 'aktiebolag') return 'Ladda upp SIE och förbered bokslut och INK2. ' + annualReportScope
  if (entity === 'enskild_firma') return 'Ladda upp SIE och förbered bokslut och NE-bilaga för enskild firma. För inkomstår 2025 och 2026 kan granskade NE-bilagor exporteras som SRU när villkoren är uppfyllda. Inlämning sker utanför Nordklart.'
  return 'Ladda upp SIE och förbered bokslut. Kontrollera vilka handlingar som stöds för din företagsform före köp.'
}

export function soleTraderScope(start?: string) {
  if (start && start < '2026-01-01') return 'För detta äldre räkenskapsår behöver årsbokslutet färdigställas externt.'
  return 'För enskild firma finns K1-utskrift från räkenskapsår som börjar 2026 om villkoren är uppfyllda. Ordinarie årsbokslut färdigställs externt.'
}

/** Evaluate history and checkout options against the same instant, including the exact expiry boundary. */
export function purchaseSnapshot(purchases: Array<PeriodPurchase & { purchase_type: string }>, now = Date.now()) {
  const purchased: string[] = []
  const reserved: string[] = []
  for (const purchase of purchases) {
    if (purchase.purchase_type !== 'year_end' || !purchase.fiscal_period_id) continue
    if (activeYearEndPurchase(purchase, now)) purchased.push(purchase.fiscal_period_id)
    else if (purchase.status === 'pending_payment' || purchase.revocation_reason === 'stripe_repurchase_review' ||
      (['paid', 'active', 'fulfilled'].includes(purchase.status) && !expiredYearEndPurchase(purchase, now))) {
      reserved.push(purchase.fiscal_period_id)
    }
  }
  return { purchased, reserved, now }
}
