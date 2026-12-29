import type { SupabaseClient } from '@supabase/supabase-js'
import { generateNEDeclaration } from '@/lib/reports/ne-bilaga/ne-engine'
import type { NEDeclaration } from '@/lib/reports/ne-bilaga/types'
import { calculateEgenavgifter } from './egenavgifter-calculator'
import { calculateRantefordelning } from './rantefordelning-calculator'
import { proposeEfPfondAvsattning } from './periodiseringsfond-ef'
import { calculateExpansionsfondChange } from './expansionsfond-calculator'
import { efInputSchema, type EfDeclarationPreviewInput } from './ef-input'
import type { EfDeclarationItem } from './types'

export type { EfDeclarationPreviewInput } from './ef-input'

// IL 33 kap. 3 §, statslåneräntan at the end of the preceding November.
// No fallback between years or for periods requiring time apportionment.
const rates: Record<number, number> = { 2025: 0.0196, 2026: 0.0255 }

export function buildEfPreview(declaration: NEDeclaration, values: EfDeclarationPreviewInput = {}) {
  const input = efInputSchema.parse(values)
  const { fiscalYear, rutor, balance, taxAnalysis } = declaration
  const year = Number(fiscalYear.end.slice(0, 4))
  const items: EfDeclarationItem[] = []
  const inputWarnings = taxAnalysis?.issues.filter(i => i.severity !== 'ok').map(i => i.message) ?? []
  const base = {
    fiscalPeriod: {id:fiscalYear.id, name:fiscalYear.name, period_start:fiscalYear.start, period_end:fiscalYear.end},
    bookedSurplus: rutor.R11, rutor, balance, taxAnalysis, items, inputWarnings, draft: true,
  }
  if (!rates[year] || fiscalYear.start !== `${year}-01-01` || fiscalYear.end !== `${year}-12-31`) {
    inputWarnings.push('För denna period krävs manuell kontroll av blankett, räntesats och periodlängd. Endast räkenskapsschemat visas.')
    return {...base, scenario:null}
  }

  inputWarnings.push('Räkneexempel i hela kronor. Tomma beloppsfält räknas som noll. Stäm av tidigare NE, fondhistorik och beslutade avgifter. R38–39 och R44–46 ingår inte.')
  if (input.kapitalunderlag === undefined) inputWarnings.push('Ange justerat ingående kapitalunderlag för att kontrollera räntefördelningen.')
  if (input.pfondReversal === undefined) inputWarnings.push('Kontrollera obligatorisk återföring av periodiseringsfond vid R32, inklusive fonder från sjätte föregående beskattningsåret.')
  const R12 = rutor.R11
  const R29 = R12 + (input.adjustmentsBeforeAllocation ?? 0)
  const interest = calculateRantefordelning({
    slrRate: rates[year], surplus: R29, kapitalunderlag: input.kapitalunderlag ?? 0,
    desiredAmount: input.positiveAllocationDesired, savedAllocation: input.savedAllocation,
  })
  if (interest) items.push(interest)
  const R30 = interest?.ne_ruta === 'R30' ? interest.amount : 0
  const R31 = interest?.ne_ruta === 'R31' ? interest.amount : 0
  if (R30 < (input.positiveAllocationDesired ?? 0)) inputWarnings.push('R30 har begränsats till tillgängligt fördelningsbelopp och positivt resultat i R29.')

  const R32 = input.pfondReversal ?? 0
  const R33 = R29 - R30 + R31 + R32
  const fund = proposeEfPfondAvsattning({surplus:R33, fiscalYear:year, desiredAmount:input.pfondDesiredAmount})
  if (fund) items.push(fund)
  const R34 = fund?.amount ?? 0
  if (!fund && input.pfondDesiredAmount) inputWarnings.push('Inget utrymme för avsättning i R34.')
  const R35 = R33 - R34
  let R36 = 0
  let R37 = 0
  if (input.expansionsfondKapitalunderlag === undefined) {
    inputWarnings.push('Ange justerat kapitalunderlag vid årets slut för att beräkna expansionsfond och kontrollera eventuell tvingande minskning. Ingen ändring har räknats med.')
  } else {
    const expansion = calculateExpansionsfondChange({
      kapitalunderlag:input.expansionsfondKapitalunderlag, surplus:R35,
      existingBalance:input.expansionsfondExistingBalance, desiredChange:input.expansionsfondDesiredChange,
    })
    if (expansion) {
      items.push(expansion)
      if (expansion.ne_ruta === 'R36') R36 = expansion.amount
      else R37 = expansion.amount
    } else if (input.expansionsfondDesiredChange) {
      inputWarnings.push('Expansionsfonden kan inte ändras med angivna belopp. Kontrollera R35, kapitalunderlaget och befintligt saldo.')
    }
  }

  const R40 = input.priorYearSchablonavdrag ?? 0
  const R41 = input.priorYearActualCharged ?? 0
  const R42 = R35 - R36 + R37 + R40 - R41
  const rows = {R12,R29,R30,R31,R32,R33,R34,R35,R36,R37,R40,R41,R42}
  if (!input.category) {
    inputWarnings.push('Ange tillämplig avgiftskategori innan R43 och överskott eller underskott kan beräknas.')
    return {...base,scenario:{...rows,R43:null,R47:null,R48:null}}
  }
  const deduction = calculateEgenavgifter({
    surplusBeforeEgenavgifter:R35-R36+R37, category:input.category,
    priorYearSchablonavdrag:R40, priorYearActualCharged:R41,
  })
  items.push(deduction)
  const R43 = deduction.amount
  const result = R42 - R43
  return {...base,scenario:{...rows,R43,R47:Math.max(0,result),R48:Math.max(0,-result)}}
}

export type EfDeclarationPreview = ReturnType<typeof buildEfPreview>

export async function computeEfDeclarationPreview(
  supabase: SupabaseClient, companyId: string, fiscalPeriodId: string, input: EfDeclarationPreviewInput = {},
): Promise<EfDeclarationPreview> {
  const declaration = await generateNEDeclaration(supabase, companyId, fiscalPeriodId)
  return buildEfPreview(declaration, input)
}
