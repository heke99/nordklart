import { adjustmentKeys, calculateAdjustments } from './ef-adjustments'
import type { SupabaseClient } from '@supabase/supabase-js'
import { PRISBASBELOPP } from '@/lib/rules/prisbasbelopp'
import { beforeClosing } from '@/lib/reports/ne-bilaga/book-checks'
import { generateNEDeclaration } from '@/lib/reports/ne-bilaga/ne-engine'
import type { NEDeclaration } from '@/lib/reports/ne-bilaga/types'
import { calculateEgenavgifter } from './egenavgifter-calculator'
import { calculateAllocation, type AllocationBalance } from './rantefordelning-calculator'
import { proposeEfPfondAteforing, proposeEfPfondAvsattning, PFOND_EF_MAX_HOLD_YEARS } from './periodiseringsfond-ef'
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
  if (declaration.bookChecks) inputWarnings.push(...beforeClosing(declaration.bookChecks))
  const base = {
    fiscalPeriod: {id:fiscalYear.id, name:fiscalYear.name, period_start:fiscalYear.start, period_end:fiscalYear.end},
    bookedSurplus: rutor.R11, rutor, balance, taxAnalysis, items, inputWarnings, draft: true,
    allocationBalance: null as AllocationBalance | null,
  }
  if (!rates[year] || fiscalYear.start !== `${year}-01-01` || fiscalYear.end !== `${year}-12-31`) {
    inputWarnings.push('För denna period krävs manuell kontroll av blankett, räntesats och periodlängd. Endast räkenskapsschemat visas.')
    return {...base, scenario:null}
  }

  inputWarnings.push('Räkneexempel i hela kronor. Tomma beloppsfält räknas som noll. Stäm av tidigare NE, fondhistorik och beslutade avgifter. Kontrollera att sjukpenning i R44 inte redan ingår i R29.')
  if (input.kapitalunderlag === undefined) {
    // IL 33 kap. 7 §. The mandatory offset can consume saved amounts before
    // any voluntary deduction. An explicitly confirmed zero is a valid basis.
    if (input.savedAllocation && input.positiveAllocationDesired) {
      inputWarnings.push('Ange justerat ingående kapitalunderlag innan sparat fördelningsbelopp används i R30. Beloppet kan först behöva kvittas mot negativ räntefördelning.')
      return { ...base, scenario: null }
    }
    inputWarnings.push('Ange justerat ingående kapitalunderlag för att kontrollera räntefördelningen.')
  }
  if ((input.r18 || input.r19) && !input.shareSource) {
    inputWarnings.push('Ange vad som redovisas i R18 och R19 för att undvika att resultatet räknas två gånger.')
    return {...base,scenario:null}
  }
  if (input.shareSource === 'jointOnly' && (input.r13 || input.r14 || input.r15 || input.r16 || input.adjustmentsBeforeAllocation !== undefined)) {
    inputWarnings.push('Ange din andel från R18 eller R19 utan nettojustering eller R13–R16.')
    return {...base,scenario:null}
  }
  const R12 = input.shareSource === 'jointOnly' ? 0 : rutor.R11
  const net = input.adjustmentsBeforeAllocation
  if (net !== undefined && (input.depositType || input.depositSurplus !== undefined || input.authorIncome !== undefined ||
    input.priorAuthorIncome !== undefined || input.earlierAuthorIncome !== undefined || adjustmentKeys.some(key =>
    input[key] !== undefined || input[`${key}Basis`] !== undefined))) {
    inputWarnings.push('Använd antingen nettojustering eller separata belopp i R13–R28. Töm det andra alternativet för att undvika dubbelräkning.')
    return {...base,scenario:null}
  }
  if (net !== undefined) inputWarnings.push('Endast nettojustering. R13–R28 är inte specificerade var för sig.')
  if (net === undefined) {
    const missing: string[] = []
    const errors: string[] = []
    for (const key of adjustmentKeys) {
      const row = key.toUpperCase()
      const amount = Math.abs(input[key] ?? 0)
      const basis = input[`${key}Basis`]
      if (basis === undefined) {
        if (amount) missing.push(row)
      } else if (amount > basis) {
        errors.push(`${row} överstiger angivet underlag på ${basis} kr.`)
      } else if (amount < basis && key !== 'r25' && key !== 'r28' && key !== 'r20') {
        inputWarnings.push(`${row} är lägre än underlaget på ${basis} kr. Kontrollera mellanskillnaden.`)
      }
    }
    if (missing.length) inputWarnings.push(`Underlag saknas för ${missing.join(', ')}. Beloppsgränserna mot underlagen har inte kontrollerats.`)
    // IL 21 kap. 30–31 §§ and 32 kap. 4 §. R28 alone cannot identify
    // account type, qualifying receipts or the adjusted surplus.
    const pastIncome = [input.priorAuthorIncome, input.earlierAuthorIncome]
      .filter((amount): amount is number => amount !== undefined)
    if ((input.authorIncome !== undefined || pastIncome.length > 0) && input.depositType !== 'author') {
      errors.push('Upphovsmannaintäkt i R28 kräver att du väljer upphovsmannakonto. Töm intäktsfälten för andra kontotyper.')
    }
    if (input.r28) {
      if (!input.depositType) {
        // Every supported single account is capped by the separately
        // supplied surplus. A missing account type cannot override a zero.
        if (input.depositSurplus !== undefined && input.r28 > input.depositSurplus) {
          errors.push(`R28 överstiger angivet överskott på ${input.depositSurplus} kr.`)
        }
        inputWarnings.push('Ange kontotyp för att kontrollera lägsta belopp, avrundning och överskottsgräns i R28.')
      } else if (input.depositType === 'review') {
        errors.push('R28 med flera eller andra kontotyper behöver bedömas separat.')
      } else {
        const [minimum, step] = {forest:[5000,100], damage:[50000,100], author:[10000,1000]}[input.depositType]
        if (input.r28 < minimum || input.r28 % step !== 0) {
          errors.push(`R28 måste vara minst ${minimum} kr och anges i hela ${step}-tal kronor för vald kontotyp.`)
        }
        // Compare with the independently adjusted surplus, never R29 (already net of R28).
        const surplus = input.depositSurplus
        const author = input.depositType === 'author'
        // IL 32 kap. 1–4 §§. Qualifying receipts impose a separate limit
        // even when the pre-deduction surplus is not yet known.
        if (author) {
          if (input.authorIncome === undefined) {
            inputWarnings.push('Upphovsmannaintäkt saknas. Intäktsgränsen för R28 har inte kontrollerats.')
          } else if (input.r28 > input.authorIncome) {
            errors.push(`R28 överstiger angiven upphovsmannaintäkt på ${input.authorIncome} kr.`)
          }
          const current = input.authorIncome
          // IL 32:3. Either comparator suffices. Unknown is distinct from zero.
          if (current !== undefined && !pastIncome.some(previous => current * 2 >= previous * 3)) {
            if (pastIncome.length === 2) {
              errors.push('R28 kräver att upphovsmannaintäkten ökat med minst 50 procent jämfört med något av de två föregående beskattningsåren.')
            } else {
              inputWarnings.push('Jämförelseunderlag saknas för att styrka en ökning med minst 50 procent i R28.')
            }
          }
        }
        if (surplus === undefined) {
          inputWarnings.push('Särskilt beräknat överskott saknas. Överskottsgränsen för R28 har inte kontrollerats.')
        } else {
          const ceiling = author ? Math.max(0, Math.min(surplus * 2 / 3, surplus - 30000)) : surplus
          const limit = Math.floor(ceiling / step) * step
          if (input.r28 > limit) {
            errors.push(limit < minimum
              ? 'Överskottet räcker inte för minsta tillåtna avdrag i R28.'
              : `R28 överstiger gränsen på ${limit} kr utifrån angivet överskott.`)
          }
        }
        inputWarnings.push(author
          ? 'Kontrollera jämförbara intäkter, överskottsunderlag, skattskyldighet och insättningsdag enligt 32 kap. 1–6 §§ IL. Avdraget får vara högst två tredjedelar av överskottet och minst 30 000 kr ska återstå.'
          : 'Kontrollera skogsintäkterna och att avdraget inte skapar underskott enligt 21 kap. IL.')
      }
    }
    if (errors.length) {
      inputWarnings.push(...errors)
      return {...base,scenario:null}
    }
  }
  if (input.r18 || input.r19 || input.r20) inputWarnings.push('Kontrollera fördelningen mellan delägare och makar mot gemensamt resultat och eventuell NEA.')
  if (input.r25 || input.r26 || input.r27 || input.r28) inputWarnings.push('Stäm av mot eventuell N8, kontobesked och särskilda villkor för avdrag och återföring.')
  const adjustments = net === undefined ? calculateAdjustments(R12,input) : {
    R13:null,R14:null,R15:null,R16:null,R17:null,R18:null,R19:null,R20:null,R21:null,
    R22:null,R23:null,R24:null,R25:null,R26:null,R27:null,R28:null,R29:R12 + net,
  }
  const {R29} = adjustments
  if (input.r28 && R29 < 0) {
    inputWarnings.push('R28 får inte skapa ett underskott. Kontrollera överskottet efter R12–R27.')
    return {...base,scenario:null}
  }
  let R32 = input.pfondReversal ?? 0
  const history = input.pfondHistory
  // IL 30 kap. 9, 11–14 §§ and 34 kap. 16, 18–23 §§. Only handle
  // a confirmed cessation without transfer. No inference from account balances.
  if (input.fundEvent === 'review') {
    inputWarnings.push('Pröva återföring och eventuellt övertagande av båda fonderna manuellt innan beräkningen fortsätter.')
    return {...base,scenario:null}
  }
  const expansionBalance = input.expansionsfondExistingBalance ?? 0
  const ceased = input.fundEvent === 'ceased'
  if (ceased && (!history || input.expansionsfondExistingBalance === undefined)) {
    inputWarnings.push('När verksamheten upphör behövs sex års fondhistorik och expansionsfondens saldo. Ange 0 för år eller saldo utan fond.')
    return {...base,scenario:null}
  }
  if (ceased && (input.pfondDesiredAmount || (input.expansionsfondDesiredChange !== undefined &&
      input.expansionsfondDesiredChange !== -expansionBalance))) {
    inputWarnings.push('Vid full återföring ska R34 vara noll och hela expansionsfonden återföras. Lämna ändringen tom för automatisk återföring.')
    return {...base,scenario:null}
  }
  if (history) {
    const oldest = year - PFOND_EF_MAX_HOLD_YEARS
    const years = Array.from({length: PFOND_EF_MAX_HOLD_YEARS}, (_,i) => oldest + i)
    if (Object.keys(history).length !== years.length || years.some(y => history[y] === undefined)) {
      inputWarnings.push(`Fyll i kvarvarande saldo för varje avsättningsår ${oldest}–${year-1}. Skriv 0 för år utan fond.`)
      return {...base, scenario:null}
    }
    const available = years.reduce((sum,y) => sum + history[y], 0)
    if (input.pfondOpeningTotal !== undefined && input.pfondOpeningTotal !== available) {
      inputWarnings.push(`Fondhistoriken summerar till ${available} kr och avviker från ingående saldo ${input.pfondOpeningTotal} kr.`)
      return {...base,scenario:null}
    }
    const mandatory = ceased ? available : history[oldest]
    if (input.pfondReversal !== undefined && (R32 < mandatory || R32 > available)) {
      inputWarnings.push(`Kontrollera R32. Minst ${mandatory} kr måste återföras. Totalt finns ${available} kr.`)
      return {...base, scenario:null}
    }
    const returns = proposeEfPfondAteforing({
      existingFonder: years.map(y => ({cohort_year:y, balance:history[y]})),
      closingYear:year, totalReturn:R32, ceased,
    })
    items.push(...returns)
    R32 = returns.reduce((sum,item) => sum + item.amount, 0)
    if (!input.fundEvent) inputWarnings.push('Kontrollera om verksamheten har upphört eller om andra särskilda regler kräver tidigare återföring eller medger övertagande.')
  } else if (input.pfondOpeningTotal !== undefined) {
    inputWarnings.push('Specificera ingående saldo på alla sex avsättningsår för att stämma av periodiseringsfonderna.')
    return {...base,scenario:null}
  } else {
    inputWarnings.push('Fondhistorik saknas. R32 och obligatorisk återföring har inte kontrollerats.')
  }
  // IL 33 kap. 5 § third paragraph. At cessation the reversals
  // remain in the adjusted surplus used to limit positive allocation.
  const allocationBasis = ceased ? R29 + R32 + expansionBalance : R29
  const {item:interest,balance:allocationBalance} = calculateAllocation({
    slrRate: rates[year], surplus: allocationBasis, kapitalunderlag: input.kapitalunderlag ?? 0,
    desiredAmount: input.positiveAllocationDesired, savedAllocation: input.savedAllocation,
    otherNegativeCapital: input.otherNegativeCapital,
  })
  if (interest) items.push(interest)
  const R30 = interest?.ne_ruta === 'R30' ? interest.amount : 0
  const R31 = interest?.ne_ruta === 'R31' ? interest.amount : 0
  if (R30 < (input.positiveAllocationDesired ?? 0)) inputWarnings.push('R30 har begränsats till tillgängligt fördelningsbelopp och positivt justerat resultat.')

  const R33 = R29 - R30 + R31 + R32
  const fund = proposeEfPfondAvsattning({surplus:R33, fiscalYear:year, desiredAmount:input.pfondDesiredAmount})
  if (fund) items.push(fund)
  const R34 = fund?.amount ?? 0
  if (!fund && input.pfondDesiredAmount) inputWarnings.push('Inget utrymme för avsättning i R34.')
  const R35 = R33 - R34
  let R36 = 0
  let R37 = 0
  if (ceased) {
    R37 = expansionBalance
    if (R37) items.push({
      kind:'expansionsfond_ateforing', ne_ruta:'R37', amount:R37,
      label:'Expansionsfond — återföring vid avslut',
      description:'Hela expansionsfonden återförs när verksamheten upphör utan övertagande.',
      computation:{existingBalance:R37, actualChange:-R37, newBalance:0}, warnings:[],
    })
    inputWarnings.push('Verksamheten har upphört. R32 och R37 ingår i underlaget för positiv räntefördelning. Kontrollera avslutsåret och återföringarna mot deklarationen.')
  } else if (input.expansionsfondKapitalunderlag === undefined) {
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

  // SKV 306 utg. 18 and 3 § lag (1991:687). Use only the deductible
  // amount supplied by the proprietor. Convert to whole kronor once.
  const R38 = input.pensionDeduction ?? 0
  const exempt = input.pensionTaxExempt ?? 0
  if (exempt > R38 || R38 > 10 * PRISBASBELOPP[year]) {
    inputWarnings.push('Kontrollera R38. Utkastet stöder avdrag upp till tio prisbasbelopp och undantaget får högst motsvara avdraget.')
    return {...base, scenario:null}
  }
  // IL 59 kap. 3–6 §§. R35 alone cannot establish qualifying income.
  // Never sum the current and preceding years or infer a basis from R35.
  if (R38 && input.pensionIncomeBasis !== undefined) {
    const limit = Math.floor(input.pensionIncomeBasis * 35 / 100)
    if (R38 > limit) {
      inputWarnings.push(`R38 överstiger 35 procent av angiven avdragsgrundande inkomst. Högst ${limit} kr ryms i detta räkneexempel. Kontrollera valt år och eventuella särskilda beslut.`)
      return {...base, scenario:null}
    }
  } else if (R38) {
    inputWarnings.push('Avdragsgrundande inkomst saknas. Gränsen på 35 procent för R38 har inte kontrollerats.')
  }
  const R39 = Math.floor((R38 - exempt) * 2426 / 10000)
  if (R38) {
    inputWarnings.push('Kontrollera aktiv näringsverksamhet och avdragsutrymme för R38, normalt högst 35 procent av avdragsgrundande inkomst för året eller föregående år. Kontrollera eventuellt undantag från löneskatt enligt 3 § lagen om särskild löneskatt på pensionskostnader. Stäm av underlaget för särskild löneskatt i INK1.')
    if (input.category === 'passive') {
      inputWarnings.push('Eget pensionssparande i R38 kräver aktiv näringsverksamhet. Kontrollera avgiftskategori och avdrag.')
      return {...base, scenario:null}
    }
  }
  const R40 = input.priorYearSchablonavdrag ?? 0
  const R41 = input.priorYearActualCharged ?? 0
  const beforeContributions = R35 - R36 + R37 - R38 - R39
  const R42 = beforeContributions + R40 - R41
  const R44 = input.sicknessBenefit ?? 0
  const R45 = input.lossUsedGeneral ?? 0
  const R46 = input.lossUsedCapital ?? 0
  // SKV 306 edition 18, NE p. 2 note 4 and the example on p. 9.
  // A cessation or unknown adjusted basis cannot support next year's balance.
  if (!ceased && input.kapitalunderlag !== undefined) {
    base.allocationBalance = allocationBalance
    if (input.savedAllocation === undefined) {
      inputWarnings.push('Sparat fördelningsbelopp vid årets ingång saknas och har räknats som noll. Stäm av mot föregående NE och hjälpblankett SKV 2196.')
    }
    if (R30 || R31 || allocationBalance.closing > allocationBalance.opening) {
      inputWarnings.push(year === 2025
        ? 'Kontrollera kapitalunderlaget i NE, Övriga uppgifter punkt 8 eller 9, och sparat positivt fördelningsbelopp i punkt 10 enligt SKV 306 utgåva 18.'
        : 'Stäm av kapitalunderlag och sparat positivt fördelningsbelopp mot årets NE och hjälpblankett SKV 2196.')
    }
  }
  const rows = {R12,...adjustments,R30,R31,R32,R33,R34,R35,R36,R37,R38,R39,R40,R41,R42}
  // Reconcile loss consumed, not the resulting deduction after any quota.
  // Entitlement and timing under IL 42:33–34, 45:32 and 46:17 need separate review.
  const capitalMismatch = input.lossCapitalBasis !== undefined && R46 !== input.lossCapitalBasis
  if (capitalMismatch) {
    inputWarnings.push(`R46 avviker från utnyttjat underskott enligt kapitalunderlagen (${input.lossCapitalBasis} kr). Stäm av hela beloppet före eventuell kvotering.`)
  }
  if (R46) {
    if (input.lossCapitalBasis === undefined) inputWarnings.push('Underlag saknas för R46. Utnyttjat underskott i kapital har inte stämts av.')
    inputWarnings.push('Kontrollera R46 mot vinsten vid försäljning av näringsfastighet och därefter näringsbostadsrätt. För andelshus anges utnyttjat underskott före kvotering till 70 procent. Slutligt underskott vid avslut prövas separat tidigast följande beskattningsår.')
  }
  if (!input.category) {
    inputWarnings.push('Ange tillämplig avgiftskategori innan R43 och överskott eller underskott kan beräknas.')
    return {...base,scenario:{...rows,R43:null,R44,R45,R46,R47:null,R48:null}}
  }
  const {employerPaidIncome: income = 0, employerPaidCosts: costs = 0} = input
  if ((income && input.employerPaidCosts === undefined) || (costs && !income)) {
    inputWarnings.push('Ange både ersättningen där uppdragsgivaren betalat arbetsgivaravgifter och tillhörande kostnader.')
    return {...base,scenario:{...rows,R43:null,R44,R45,R46,R47:null,R48:null}}
  }
  if (income) inputWarnings.push('Redovisa även ersättning och tillhörande kostnader i INK1 punkt 10.5.')
  const deduction = calculateEgenavgifter({
    surplusBeforeEgenavgifter:beforeContributions - Math.max(0, income - costs), category:input.category,
    priorYearSchablonavdrag:R40, priorYearActualCharged:R41,
  })
  items.push(deduction)
  const R43 = deduction.amount
  const beforeLossUse = R42 - R43 + R44
  const calculated = {...rows,R43,R44,R45,R46}
  if (R45) {
    // IL 62 kap. 2–4 §§. Special relief for artists requires separate review.
    if (input.category === 'passive') {
      inputWarnings.push('R45 kräver aktiv näringsverksamhet. Kontrollera avdraget och avgiftskategorin.')
      return {...base,scenario:{...calculated,R47:null,R48:null}}
    }
    const start = input.lossStartYear
    if (R45 > 100000 || (start !== undefined && (start > year || year-start > 4))) {
      inputWarnings.push('R45 för nystartad verksamhet gäller högst 100 000 kr per år under startåret och de fyra följande beskattningsåren. Litterär eller konstnärlig verksamhet kräver separat prövning.')
      return {...base,scenario:{...calculated,R47:null,R48:null}}
    }
    if (start === undefined) inputWarnings.push('Startår saknas. Femårsgränsen för R45 har inte kontrollerats.')
    inputWarnings.push('Kontrollera liknande verksamhet under de fem beskattningsåren före starten, fastighetsval och förvärv från närstående enligt 62 kap. 3 § inkomstskattelagen.')
  }
  if (capitalMismatch) return {...base,scenario:{...calculated,R47:null,R48:null}}
  if (R45 || R46) {
    inputWarnings.push('Kontrollera villkoren för allmänt avdrag och avdrag i kapital. Samma underskott får bara användas en gång.')
    if (R45 + R46 > Math.max(0, -beforeLossUse)) {
      inputWarnings.push('R45 och R46 överstiger tillgängligt underskott. Rätta beloppen innan resultatet kan visas.')
      return {...base,scenario:{...calculated,R47:null,R48:null}}
    }
  }
  const result = beforeLossUse + R45 + R46
  if (year === 2025) {
    const passive = input.category === 'passive'
    inputWarnings.push('Stäm av mot INK1 för inkomstår 2025 (SKV 306 utgåva 18). ' + [
      R30 && 'R30 → 11.1', R31 && 'R31 → 11.2', R36 && 'R36 → 12.1', R37 && 'R37 → 12.2',
      R38 && 'R38 → kontrollera underlaget i 10.6 med hänsyn till eventuellt undantag',
      R45 && 'R45 → 14.1',
      result > 0 && (passive ? 'R47 → 10.3' : 'R47 → 10.1'),
      result < 0 && (passive ? 'R48 → 10.4' : 'R48 → 10.2'),
    ].filter(Boolean).join(' · '))
  } else inputWarnings.push('Kontrollera rutnumren mot årets INK1 och NE innan belopp förs över.')
  return {...base,scenario:{...calculated,R47:Math.max(0,result),R48:Math.max(0,-result)}}
}

export type EfDeclarationPreview = ReturnType<typeof buildEfPreview>

export async function computeEfDeclarationPreview(
  supabase: SupabaseClient, companyId: string, fiscalPeriodId: string, input: EfDeclarationPreviewInput = {},
): Promise<EfDeclarationPreview> {
  const declaration = await generateNEDeclaration(supabase, companyId, fiscalPeriodId)
  return buildEfPreview(declaration, input)
}
