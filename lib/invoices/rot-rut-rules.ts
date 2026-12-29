import { roundOre } from '@/lib/money'

/**
 * Preliminary 2026 invoice deduction under IL 67 kap. 18–19 §§.
 * Only flag labour, at its discounted price including VAT. The actual
 * entitlement depends on payment year, other providers and available tax.
 */
/** Percentage of eligible amount deducted for ROT (renovation). 2026 rule. */
export const ROT_PERCENT = 0.30

/** Percentage of eligible amount deducted for RUT (household services). 2026 rule. */
export const RUT_PERCENT = 0.50

/** Maximum yearly ROT deduction per person, in kr. 2026 rule. */
export const ROT_MAX = 50000

/** Maximum yearly RUT deduction per person, in kr. 2026 rule. */
export const RUT_MAX = 75000

export type DeductionType = 'rot' | 'rut'

/** Skatteverket work codes used by Husavdragstjänsten. Maps a free-text */
/** "what the worker did" label to the official code the Skatteverket file */
/** will need. v1 stores both — the label is shown on the PDF; the code is */
/** stored as `work_type` for the future submission file. */
export const ROT_WORK_TYPES = [
  { code: 'BYGG', label: 'Byggnadsarbete' },
  { code: 'EL', label: 'Elarbete' },
  { code: 'GLAS_PLAT', label: 'Glas- och plåtarbete' },
  { code: 'MARK_DRAN', label: 'Mark- och dräneringsarbete' },
  { code: 'MURNING', label: 'Murnings- och putsarbete' },
  { code: 'MALNING', label: 'Mål- och tapetseringsarbete' },
  { code: 'VVS', label: 'VVS-arbete' },
] as const

export const RUT_WORK_TYPES = [
  { code: 'STAD', label: 'Städning, tvätt och vård av kläder' },
  { code: 'KLAD', label: 'Klädvård i hemmet' },
  { code: 'TRADGARD', label: 'Trädgårdsarbete' },
  { code: 'BARNPASS', label: 'Barnpassning' },
  { code: 'PERSONLIG_OMS', label: 'Personlig omsorg' },
  { code: 'FLYTT', label: 'Flytthjälp' },
  { code: 'REPARATION', label: 'Reparation av vitvaror' },
  { code: 'IT', label: 'IT-tjänster i hemmet' },
  { code: 'MOBLERING', label: 'Möblering och tillsyn av bostad' },
  { code: 'TRANSPORT', label: 'Transport till och från återvinning' },
] as const

export interface ItemForDeduction {
  /** Unit price (per `quantity`). Same field as invoice_items.unit_price. */
  unit_price: number
  /** Quantity. Same field as invoice_items.quantity. */
  quantity: number
  /** 'rot' | 'rut' | null. Drives whether the deduction kicks in at all. */
  deduction_type?: DeductionType | null
  line_type?: 'text' | 'product'
  /** Rate in percentage points. The invoice builder resolves default rates. */
  vat_rate?: number
  /** Stored VAT for an existing line, including an explicit zero. */
  vat_amount?: number | null
  /** Buyer may request a smaller deduction, never an increase. */
  deduction_limit?: number | null
  labor_hours?: number | null
}

/**
 * Compute the deduction amount for a single invoice item. Returns 0 when
 * the item has no deduction_type. The result is always >= 0 and <= line
 * total (no over-deduction even if percentages are tweaked).
 */
export function computeDeduction(item: ItemForDeduction): number {
  if (item.line_type === 'text' || !item.deduction_type) return 0
  const net = roundOre(item.unit_price * item.quantity)
  if (net <= 0) return 0
  const vat = item.vat_amount ?? roundOre(net * (item.vat_rate ?? 0) / 100)
  const gross = roundOre(net + vat)
  const percent = item.deduction_type === 'rot' ? ROT_PERCENT : RUT_PERCENT
  return roundOre(Math.max(0, Math.min(gross * percent, item.deduction_limit ?? gross)))
}

/**
 * Sum the per-item deduction over an invoice. Returns the total to store
 * on invoices.deduction_total and to use as the 1513 debit amount.
 */
export function computeInvoiceDeductionTotal(items: ItemForDeduction[]): number {
  let total = 0
  for (const item of items) {
    total += computeDeduction(item)
  }
  return roundOre(total)
}

/**
 * Sum per deduction kind. Used to surface separate cap warnings.
 */
export function computeDeductionTotalsByKind(items: ItemForDeduction[]): {
  rot: number
  rut: number
} {
  let rot = 0
  let rut = 0
  for (const item of items) {
    const amount = computeDeduction(item)
    if (item.deduction_type === 'rot') rot += amount
    else if (item.deduction_type === 'rut') rut += amount
  }
  return {
    rot: roundOre(rot),
    rut: roundOre(rut),
  }
}

export interface ValidateInvoiceItem extends ItemForDeduction {
  housing_designation?: string | null
}

export interface ValidationResult {
  errors: string[]
  warnings: string[]
}

/**
 * Validate ROT/RUT prerequisites against a draft invoice.
 *
 * The UI warns on caps. A write must not create an excessive tax receivable.
 *
 * The function takes invoice-level metadata as separate arguments rather
 * than reading them off the items array so callers can compose it from
 * either a HTTP request body or the form state without restructuring.
 */
export function validateInvoice(
  items: ValidateInvoiceItem[],
  personnummerProvided: boolean,
  housingDesignationProvided: boolean,
): ValidationResult {
  const errors: string[] = []
  const warnings: string[] = []

  const products = items.filter(item => item.line_type !== 'text')
  const hasAnyDeduction = products.some((item) => item.deduction_type)
  const hasAnyRot = products.some((item) => item.deduction_type === 'rot')

  if (hasAnyDeduction && !personnummerProvided) {
    errors.push('Personnummer krävs för ROT/RUT-avdrag.')
  }

  // ROT requires fastighetsbeteckning per Skatteverket's Husavdragstjänst.
  // RUT does not (in 2026 the Skatteverket file accepts RUT without it).
  if (hasAnyRot && !housingDesignationProvided) {
    errors.push('Fastighetsbeteckning krävs för ROT-avdrag.')
  }

  if (hasAnyDeduction && products.some(item => item.unit_price * item.quantity < 0)) {
    errors.push('Ange priser efter rabatt på respektive rad för fakturor med ROT/RUT.')
  }
  const { rot, rut } = computeDeductionTotalsByKind(products)

  if (rot > ROT_MAX) {
    warnings.push(
      `ROT-avdraget på denna faktura (${rot.toFixed(2)} kr) överstiger årsmaximum ${ROT_MAX.toLocaleString('sv-SE')} kr. ` +
        'Kunden behöver kontrollera sitt återstående utrymme själv.',
    )
  }
  if (roundOre(rot + rut) > RUT_MAX) {
    warnings.push(
      `ROT och RUT tillsammans (${roundOre(rot + rut).toFixed(2)} kr) överstiger årsmaximum ${RUT_MAX.toLocaleString('sv-SE')} kr. ` +
        'Kunden behöver kontrollera sitt återstående utrymme själv.',
    )
  }

  return { errors, warnings }
}

/**
 * Upper bound for one buyer's share of a paid instalment, in SEK.
 * 7–8 §§ lagen (2009:194). This never submits or approves a claim.
 * The caller allocates gross labour and payment separately for each buyer
 * and instalment. Prior usage includes outstanding requests for that year.
 * Unknown usage is deliberately distinct from verified zero.
 */
export function paymentCeiling2026(input: {
  kind: DeductionType
  paidOn: string
  completedOn: string | null
  asOf: string
  electronicallyPaid: boolean
  labourIncludingVat: number
  labourPaid: number
  invoiceDeduction: number
  priorUsage: { rot: number; rut: number } | null
}): { paymentYear: 2026; statutoryDeadline: string; ceiling: number | null } {
  const { paidOn, completedOn, asOf, priorUsage, labourIncludingVat, labourPaid, invoiceDeduction } = input
  const validDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day)
    && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day
  if (!validDay(paidOn) || !paidOn.startsWith('2026-') || !validDay(asOf) || (completedOn !== null && !validDay(completedOn))) {
    throw new Error('Kontrollera datumen. Beräkningen gäller betalningar under 2026.')
  }
  if ([labourIncludingVat, labourPaid, invoiceDeduction, priorUsage?.rot ?? 0, priorUsage?.rut ?? 0]
    .some(value => !Number.isFinite(value) || value < 0)) throw new Error('Ogiltigt belopp för ROT/RUT.')
  // The statutory deadline is nominal. A filing workflow must check holiday
  // extensions before treating an application as late.
  const period = { paymentYear: 2026 as const, statutoryDeadline: '2027-01-31' }
  if (!input.electronicallyPaid || !completedOn || completedOn > asOf || paidOn > asOf || !labourPaid) {
    return { ...period, ceiling: 0 }
  }
  if (!priorUsage || asOf > period.statutoryDeadline) return { ...period, ceiling: null }
  const ceiling = Math.min(
    invoiceDeduction, roundOre(labourIncludingVat - labourPaid),
    input.kind === 'rot' ? labourPaid * 3 / 7 : labourPaid,
    roundOre(RUT_MAX - priorUsage.rot - priorUsage.rut),
    input.kind === 'rot' ? roundOre(ROT_MAX - priorUsage.rot) : RUT_MAX,
  )
  // A ceiling must never be rounded up beyond the statutory fraction.
  return { ...period, ceiling: Math.max(0, Math.floor(ceiling)) }
}
