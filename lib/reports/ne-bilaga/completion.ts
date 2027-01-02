import { z } from 'zod'
import { calculateAdjustments } from '@/lib/bokslut/enskild-firma/ef-adjustments'
import { calculateAllocation } from '@/lib/bokslut/enskild-firma/rantefordelning-calculator'
import { calculateEgenavgifter } from '@/lib/bokslut/enskild-firma/egenavgifter-calculator'
import { fiscalPeriodProblem, validPeriodDate } from '@/lib/bookkeeping/validate-period-duration'
import { PRISBASBELOPP } from '@/lib/rules/prisbasbelopp'
import { personalIdentityValid, sruStamp } from '../sru/transfer'
import { NE_SRU_FIELD_CODES, type NEDeclaration } from './types'

// SKV 2161 editions 13 and 14. Intermediate totals appear on the printed
// form but have no SRU codes. All amounts are whole SEK. R20 is a net share.
export const NE_ROW_LABELS = {
  R12: 'Bokfört resultat från R11',
  R13: 'Bokförda kostnader som inte får dras av',
  R14: 'Bokförda intäkter som inte ska tas upp',
  R15: 'Skattepliktiga intäkter som inte bokförts',
  R16: 'Avdragsgilla kostnader som inte bokförts',
  R17: 'Sammanlagt resultat av verksamheten',
  R18: 'Annans överskott eller min andel av underskott',
  R19: 'Annans underskott eller min andel av överskott',
  R20: 'Min andel som medhjälpande make (+) eller andel till medhjälpande make (−)',
  R21: 'Min andel av resultatet',
  R22: 'Min andel av övriga kostnadsjusteringar',
  R23: 'Min andel av övriga intäktsjusteringar',
  R24: 'Outnyttjat underskott från föregående år, se R48',
  R25: 'Skogsavdrag eller substansminskningsavdrag enligt N8',
  R26: 'Återföring av värdeminskningsavdrag m.m. vid avyttring eller avskattning',
  R27: 'Uttag från särskilt konto, t.ex. skogskonto eller upphovsmannakonto',
  R28: 'Avdragsgill insättning på särskilt konto, t.ex. skogskonto eller upphovsmannakonto',
  R29: 'Resultat före räntefördelning',
  R30: 'Positiv räntefördelning',
  R31: 'Negativ räntefördelning efter kvittning',
  R32: 'Återföring av periodiseringsfond',
  R33: 'Resultat före avsättning till periodiseringsfond',
  R34: 'Avsättning till periodiseringsfond',
  R35: 'Resultat före ökning av expansionsfond',
  R36: 'Ökning av expansionsfond',
  R37: 'Minskning av expansionsfond',
  R38: 'Avdrag för eget pensionssparande',
  R39: 'Särskild löneskatt på pensionssparavdrag',
  R40: 'Föregående års medgivna avdrag för egenavgifter eller löneskatt, se R43',
  R41: 'Påförda egenavgifter eller löneskatt enligt slutskattebesked',
  R42: 'Resultat före årets avgiftsavdrag',
  R43: 'Årets avdrag för egenavgifter eller särskild löneskatt',
  R44: 'Sjukpenning som hör till näringsverksamheten',
  R45: 'Underskott som utnyttjas som allmänt avdrag',
  R46: 'Underskott som utnyttjas i kapital före eventuell kvotering',
  R47: 'Överskott',
  R48: 'Underskott',
} as const
export type NECompletionRow = keyof typeof NE_ROW_LABELS

const enteredRows = [
  'R13', 'R14', 'R15', 'R16', 'R18', 'R19', 'R20', 'R22', 'R23', 'R24', 'R25', 'R26', 'R27', 'R28',
  'R30', 'R32', 'R34', 'R36', 'R37', 'R38', 'R40', 'R41', 'R43', 'R44', 'R45', 'R46',
] as const
const otherLabels = {
  carDeduction: 'Avdragen kostnad för egen bil enligt schablon (25 kr/mil)',
  interestDeducted: 'Avdragna ränteutgifter enligt kontrolluppgifter',
  depreciationReversal: 'Återförda belopp vid restvärdesavskrivning',
  buildingDepreciation: 'Kvarvarande värdeminskningsavdrag för byggnader vid årets slut',
  landDepreciation: 'Kvarvarande värdeminskningsavdrag för markanläggningar vid årets slut',
  replacementFunds: 'Ersättningsfonder vid årets slut (endast 2025)',
  allocationCapital: 'Justerat kapitalunderlag för räntefördelning enligt SKV 2196 (±, ange även noll)',
  otherNegativeCapital: 'Övriga negativa kapitalunderlag, till exempel för handelsbolag (med minustecken, annars noll)',
  employerPaidIncome: 'Intäkter där uppdragsgivaren betalat arbetsgivaravgifter (ange även noll)',
  employerPaidCosts: 'Kostnader för dessa intäkter inklusive deras andel av gemensamma kostnader (ange även noll)',
  savedAllocation: 'Sparat positivt fördelningsbelopp vid årets ingång (ange även noll)',
  reserveOpening: 'Periodiseringsfonder vid årets ingång (ange även noll)',
  reserveDue: 'Belopp som senast i år måste återföras av ingående periodiseringsfonder (ange även noll om fonder finns)',
  expansionOpening: 'Expansionsfond vid årets ingång (ange även noll)',
  expansionCapital: 'Kapitalunderlag för expansionsfond vid årets slut (±)',
  pensionBasis: 'Avdragsgrundande inkomst för R38, välj årets eller föregående års belopp',
  pensionExempt: 'Del av R38 som är undantagen från särskild löneskatt',
  lossStartYear: 'Startår för nystartad verksamhet vid avdrag i R45 (fyra siffror)',
  artisticLoss: 'Avdragsgillt underskott i litterär eller konstnärlig verksamhet vid R45',
  capitalLoss: 'Utnyttjat underskott enligt kapitalunderlagen för R46 före kvotering',
} as const
export const NE_DEPOSIT_TYPES = {
  forest: 'Skogskonto',
  damage: 'Skogsskadekonto',
  author: 'Upphovsmannakonto',
  nature: 'Naturvårdskonto',
  review: 'Flera konton eller annat specialfall',
} as const
const depositLabels = {
  depositPaid: 'Insatt belopp enligt kontobesked',
  depositSurplus: 'Särskilt beräknat överskott före avdraget i R28',
  forestLimit: 'Kontrollerat avdragsutrymme för skogsintäkterna enligt 21 kap. 25–29 §§ inkomstskattelagen',
  authorIncome: 'Avdragsgrundande upphovsmannaintäkt i år',
  priorAuthorIncome: 'Upphovsmannaintäkt föregående beskattningsår',
  earlierAuthorIncome: 'Upphovsmannaintäkt två beskattningsår tillbaka',
  natureCompensation: 'Ersättning enligt naturvårdsavtalet',
  natureYears: 'Avtalstid i hela år',
} as const
export type NEAmountField = typeof enteredRows[number] | keyof typeof otherLabels | keyof typeof depositLabels
interface AmountField { key: NEAmountField; label: string; signed: boolean }
export const NE_INPUT_FIELDS: AmountField[] = enteredRows.map(key => ({
  key,
  label: key + ' ' + NE_ROW_LABELS[key] + (key === 'R43' ? ' (tomt ger schablon)' : ''),
  signed: key === 'R20' || key === 'R41',
}))
export const NE_OTHER_FIELDS: AmountField[] = (Object.keys(otherLabels) as (keyof typeof otherLabels)[]).map(key => ({
  key, label: otherLabels[key], signed: key === 'allocationCapital' || key === 'expansionCapital' || key === 'otherNegativeCapital',
}))
export const NE_DEPOSIT_FIELDS = (Object.keys(depositLabels) as (keyof typeof depositLabels)[]).map(key => ({
  key, label: depositLabels[key], signed: false,
}))

const MAX_AMOUNT = 999_999_999_999
const amounts = Object.fromEntries([...NE_INPUT_FIELDS, ...NE_OTHER_FIELDS, ...NE_DEPOSIT_FIELDS].map(({ key, signed }) => [
  key, z.number().int().min(signed ? -MAX_AMOUNT : 0).max(MAX_AMOUNT).optional(),
])) as Record<NEAmountField, z.ZodOptional<z.ZodNumber>>

// Optional on save so that interrupted questionnaires remain editable.
// Schema rejects attempts to supply calculated rows or override SRU codes.
export const neCompletionSchema = z.strictObject({
  ...amounts,
  businessDescription: z.string().trim().max(80).optional(),
  category: z.enum(['full', 'reduced', 'none', 'passive']).optional(),
  depositType: z.enum(Object.keys(NE_DEPOSIT_TYPES) as (keyof typeof NE_DEPOSIT_TYPES)[]).optional(),
  natureAgreement: z.string().max(10).optional(),
  outsideEEA: z.boolean().optional(),
  simplified: z.boolean().optional(),
  assisted: z.boolean().optional(),
  responsiblePerson: z.string().trim().max(12).optional(),
  shareSource: z.enum(['lead','jointOnly','ownPlusJoint','ownNEA']).optional(),
  accountsConfirmed: z.boolean().optional(),
  adjustmentReason: z.string().trim().max(500).optional(),
  leasedCar: z.boolean().optional(),
  ceased: z.boolean().optional(),
  reviewed: z.boolean().optional(),
})
export type NECompletionInput = z.infer<typeof neCompletionSchema>
export interface NECompletion {
  input: NECompletionInput
  rows: Record<NECompletionRow, number>
  errors: string[]
  warnings: string[]
  ready: boolean
  savedAllocationClosing: number
  expansionClosing: number
}
type BookedNE = Pick<NEDeclaration, 'rutor' | 'balance' | 'fiscalYear' | 'bookChecks'> & Partial<Pick<NEDeclaration, 'companyInfo'>>
export function neBalance(declaration: BookedNE, input: NECompletionInput) {
  return input.simplified && declaration.bookChecks ? declaration.bookChecks.k1Balance : declaration.balance
}

export function neConfirmations(declaration: BookedNE, input: NECompletionInput) {
  const checks = declaration.bookChecks
  if (!checks || input.shareSource === 'jointOnly') return []
  return input.simplified ? [...checks.confirm, ...checks.k1Confirm] : checks.confirm
}

const rates: Record<number, number> = { 2025: 0.0196, 2026: 0.0255 }

function checkBooks(declaration: BookedNE, input: NECompletionInput, errors: string[]) {
  const { fiscalYear, rutor, bookChecks } = declaration
  const balance = neBalance(declaration, input)
  const { start, end } = fiscalYear
  if (fiscalPeriodProblem(start, end) || !/^202[56]-12-31$/.test(end)) {
    errors.push('NE kan färdigställas för giltiga räkenskapsår som slutar 31 december 2025 eller 2026.')
  }
  if (!fiscalYear.isClosed) errors.push('Stäng räkenskapsåret innan du färdigställer NE.')
  const amounts = { ...balance, ...rutor }
  for (const key of Object.keys(NE_SRU_FIELD_CODES) as (keyof typeof amounts)[]) {
    if (!Number.isSafeInteger(amounts[key]) || Math.abs(amounts[key]) > MAX_AMOUNT) {
      errors.push('Kontrollera bokföringsunderlaget. Samtliga B1–B16 och R1–R11 ska finnas i hela kronor.')
      return
    }
  }
  const { B1,B2,B3,B4,B5,B6,B7,B8,B9,B10,B11,B12,B13,B14,B15,B16 } = balance
  const { R1,R2,R3,R4,R5,R6,R7,R8,R9,R10,R11 } = rutor
  if (B1+B2+B3+B4+B5+B6+B7+B8+B9 !== B10+B11+B12+B13+B14+B15+B16) {
    errors.push('Kontrollera eget kapital i B10 mot tillgångar och skulder.')
  }
  if (R11 !== R1+R2+R3+R4-R5-R6-R7-R8-R9-R10) errors.push('R11 stämmer inte med R1–R10.')
  if (input.shareSource === 'jointOnly') return
  if (input.simplified) {
    if (bookChecks?.k1Errors.length) errors.push(...bookChecks.k1Errors)
    else if (B11 || B12) errors.push('B11 och B12 får inte fyllas i vid förenklat årsbokslut.')
  }
  if (neConfirmations(declaration, input).length && !input.accountsConfirmed) {
    errors.push('Stäm av och bekräfta de markerade kontona mot bokslutsunderlaget.')
  }
  if (bookChecks && !input.adjustmentReason) {
    for (const key of ['R13','R14'] as const) {
      const evidence = bookChecks.adjustments[key]
      if (evidence > (input[key] ?? 0)) {
        errors.push(`Kontrollera ${key} mot konto ${key === 'R13' ? '6982' : '8314'} på ${evidence} kr. Justera beloppet eller förklara avvikelsen.`)
      }
    }
  }
  if (input.ceased && (bookChecks?.outstanding || Object.values(balance).some(amount => amount !== 0))) {
    errors.push('Vid avslutad verksamhet får inga tillgångar eller skulder stå kvar. Stäm av uttag, försäljningar och skulder i bokföringen.')
  }
}

function checkSharing(declaration: BookedNE, input: NECompletionInput, errors: string[]) {
  const { shareSource, responsiblePerson } = input
  if (!shareSource && (input.R18 || input.R19 || responsiblePerson)) {
    errors.push('Ange om R18 och R19 avser egen NEA eller gemensam verksamhet och vems bokföring som ingår.')
  }
  if (shareSource === 'ownNEA' && responsiblePerson) {
    errors.push('Lämna personnummer för redovisningsansvarig tomt när du endast överför från egen NEA.')
  }
  if (shareSource && shareSource !== 'ownNEA') {
    const own = declaration.companyInfo?.orgNumber?.replace(/\D/g,'').slice(-10)
    if (!responsiblePerson) errors.push('Ange redovisningsansvarigs personnummer vid gemensam verksamhet.')
    else if (own && (responsiblePerson.slice(-10) === own) !== (shareSource === 'lead')) {
      errors.push('Personnumret för redovisningsansvarig stämmer inte med den valda rollen i verksamheten.')
    }
  }
  if (shareSource === 'jointOnly' && input.R18 === undefined && input.R19 === undefined) {
    errors.push('Ange din andel i R18 eller R19. Skriv noll om andelen är noll.')
  }
  if (shareSource === 'jointOnly' && (input.R13 || input.R14 || input.R15 || input.R16)) {
    errors.push('När någon annan redovisar hela verksamheten börjar du vid R18 eller R19. Töm R13–R16.')
  }
}

function checkAnswers(input: NECompletionInput, year: number, errors: string[], warnings: string[]) {
  if (!input.businessDescription || /[^\x20-\x7e\xa0-\xff]|#/.test(input.businessDescription)) {
    errors.push('Ange verksamhetens art med högst 80 tecken i ISO 8859-1 utan # eller radbrytningar.')
  }
  if (!input.category) errors.push('Välj avgiftskategori efter kontroll av årets regler.')
  if ([input.outsideEEA, input.simplified, input.assisted, input.leasedCar].includes(undefined)) {
    errors.push('Besvara frågorna om verksamhet utanför EES, förenklat årsbokslut, hjälp med årsbokslutet och bilkostnader.')
  }
  if (input.responsiblePerson) {
    const today = sruStamp(new Date()).slice(0, 8).replace(/^(....)(..)(..)$/, '$1-$2-$3')
    if (!personalIdentityValid(input.responsiblePerson, today)) errors.push('Kontrollera redovisningsansvarigs personnummer med 12 siffror.')
  }
  if (input.responsiblePerson || input.R20) warnings.push('Stäm av fördelningen mellan delägare eller makar. Eventuell NEA lämnas separat.')
  if (input.R25 || input.R26) warnings.push('Kontrollera underlaget för R25 och R26. Eventuell N8 lämnas separat.')
  if (input.R27 || input.R28) warnings.push('Stäm av R27 och R28 mot kontobesked, kontots beloppsgränser och årets avdragsutrymme.')
  checkDeposit(input, year, errors, warnings)
  if (year !== 2025 && input.replacementFunds) errors.push('Från 2026 redovisas ersättningsfonder på N12, inte på NE.')
  if (year === 2026) warnings.push('Redovisa eventuella ersättningsfonder separat på N12 för 2026.')
  if (input.allocationCapital === undefined || input.savedAllocation === undefined) {
    errors.push('Ange kapitalunderlag för räntefördelning och tidigare sparat fördelningsbelopp. Ange noll om belopp saknas.')
  }
  if (input.reserveOpening === undefined || input.expansionOpening === undefined) {
    errors.push('Ange ingående periodiseringsfonder och expansionsfond. Ange noll om fond saknas.')
  }
  if (input.ceased === undefined && (input.reserveOpening || input.expansionOpening || input.R34 || input.R36 ||
      input.allocationCapital || input.savedAllocation)) errors.push('Ange om verksamheten har upphört för att kontrollera fonder och räntefördelning.')
  if (!input.reviewed) errors.push('Bekräfta att underlag, belopp, tomma fält och övriga uppgifter är granskade.')
}

// IL 21 kap. 21–33 §§ and 32 kap. 1–6 §§. The adjusted income ceiling is
// an independent input. R29 is already net of the requested deduction.
function checkDeposit(input: NECompletionInput, year: number, errors: string[], warnings: string[]) {
  const { R28 = 0, depositType: type, depositPaid, depositSurplus } = input
  if (!R28) {
    if (type || input.natureAgreement || NE_DEPOSIT_FIELDS.some(({ key }) => input[key] !== undefined)) {
      errors.push('Ange avdraget i R28 eller töm kontotyp och tillhörande underlag.')
    }
    return
  }
  if (!type || type === 'review') {
    errors.push(type ? 'R28 med flera konton eller specialfall behöver bedömas separat.' : 'Välj kontotyp för R28.')
    return
  }
  const [minimum, step] = { forest: [5000,100], damage: [50000,100], author: [10000,1000], nature: [25000,100] }[type]
  if (R28 < minimum || R28 % step) {
    errors.push('R28 måste vara minst ' + minimum + ' kr i hela ' + step + '-tal för vald kontotyp.')
  }
  if (depositPaid === undefined || R28 > depositPaid) errors.push('Ange ett insatt belopp som täcker avdraget i R28.')
  if (depositSurplus === undefined || R28 > depositSurplus) {
    errors.push('Ange ett särskilt beräknat överskott som täcker avdraget i R28.')
  }
  const prior = [input.priorAuthorIncome, input.earlierAuthorIncome].filter((v): v is number => v !== undefined)
  if (type === 'author') {
    const income = input.authorIncome
    if (income === undefined || R28 > income) errors.push('R28 kräver en upphovsmannaintäkt som täcker avdraget.')
    if (income !== undefined && !prior.some(previous => income * 2 >= previous * 3)) {
      errors.push('Ange jämförelsebelopp som styrker minst 50 procents ökning mot något av de två föregående beskattningsåren för R28.')
    }
    if (depositSurplus !== undefined && (R28 * 3 > depositSurplus * 2 || depositSurplus - R28 < 30000)) {
      errors.push('R28 får högst vara två tredjedelar av överskottet före avdraget och årets avdrag för egenavgifter. Minst 30 000 kr ska återstå.')
    }
    warnings.push('Kontrollera obegränsad skattskyldighet vid årets slut. Uteslut fotografiska verk och uttag från upphovsmannakonto från intäktsunderlaget.')
  } else if (input.authorIncome !== undefined || prior.length) {
    errors.push('Töm upphovsmannaintäkterna när du väljer ett annat konto i R28.')
  }
  if (type === 'nature') {
    // SFS 2026:114, transition points 1–2. One qualifying agreement per calculation.
    const date = input.natureAgreement
    if (year < 2026 || !date || !validPeriodDate(date) || date < '2026-04-01' || date > year + '-12-31' ||
        (input.natureYears ?? 0) < 5) {
      errors.push('R28 kräver ett naturvårdsavtal på minst fem år som ingåtts tidigast 1 april 2026 och senast vid årets slut.')
    }
    if (input.natureCompensation === undefined || R28 * 10 > input.natureCompensation * 9) {
      errors.push('Ange ersättningen för naturvårdsavtalet. R28 får högst vara 90 procent av ersättningen.')
    }
    warnings.push('Kontrollera det skriftliga naturvårdsavtalet och att insättningen hör till rätt avtal och beskattningsår.')
  } else if (input.natureAgreement || input.natureYears !== undefined || input.natureCompensation !== undefined) {
    errors.push('Töm uppgifterna om naturvårdsavtal när du väljer ett annat konto i R28.')
  }
  if (type === 'forest' || type === 'damage') {
    if (input.forestLimit === undefined || R28 > input.forestLimit) {
      errors.push('Kontrollera avdragsutrymmet för skogsintäkterna. R28 får inte överstiga underlaget.')
    }
    warnings.push('Stäm av intäktsslag och procentsatser för skogsintäkterna. Kontrollera även skadevillkoren vid skogsskadekonto.')
  } else if (input.forestLimit !== undefined) {
    errors.push('Töm avdragsutrymmet för skogsintäkterna när du väljer ett annat konto i R28.')
  }
}

// IL 30 kap. 3, 6–9 §§ and 34 kap. 4–6, 14–16 §§. Opening balances
// concern the taxpayer. A balance on a BAS account cannot replace them.
function checkReserves(input: NECompletionInput, R33: number, R35: number, errors: string[]) {
  const { R32 = 0, R34 = 0, R36 = 0, R37 = 0, reserveOpening = 0, reserveDue = 0, expansionOpening = 0 } = input
  if (reserveOpening && input.reserveDue === undefined && !input.ceased) {
    errors.push('Ange lägsta återföring i år. Kontrollera särskilt fonder från sjätte föregående beskattningsåret.')
  }
  if (R32 < reserveDue || R32 > reserveOpening || reserveDue > reserveOpening) {
    errors.push('R32 måste täcka obligatorisk återföring och får inte överstiga ingående periodiseringsfonder.')
  }
  if (R34 > Math.floor(Math.max(0, R33) * 3 / 10)) errors.push('R34 får högst vara 30 procent av överskottet i R33.')
  if (R36 && R37) errors.push('Ange endast årets nettoändring i antingen R36 eller R37.')
  if (R36 > Math.max(0, R35)) errors.push('R36 överstiger överskottet i R35.')
  if (R37 > expansionOpening) errors.push('R37 överstiger ingående expansionsfond.')
  const expansionClosing = expansionOpening + R36 - R37
  if (expansionClosing > 0) {
    if (input.expansionCapital === undefined) {
      errors.push('Ange kapitalunderlag vid årets slut för kvarvarande expansionsfond.')
    } else if (expansionClosing > Math.floor(Math.max(0, input.expansionCapital) * 12594 / 10000)) {
      errors.push('Expansionsfonden överstiger 125,94 procent av positivt kapitalunderlag. Kontrollera R36 och R37.')
    }
  }
  if (input.ceased && (reserveOpening !== R32 || R34 || R36 || expansionClosing)) {
    errors.push('Vid avslut utan övertagande måste alla fonder återföras i R32 och R37. Övertagande kräver separat bedömning.')
  }
  return expansionClosing
}

// IL 59 kap. 1 a, 3–6 §§ and 3 § lag (1991:687). The income basis is
// the eligible income in one year, not a combination of two years.
function pensionTax(input: NECompletionInput, year: number, errors: string[]) {
  const { R38 = 0, pensionExempt = 0, pensionBasis } = input
  if (pensionExempt > R38) errors.push('Undantaget från särskild löneskatt får inte överstiga R38.')
  if (R38 && (input.category === 'passive' || pensionBasis === undefined ||
      R38 > Math.floor(pensionBasis * 35 / 100) || R38 > 10 * PRISBASBELOPP[year])) {
    errors.push('R38 kräver aktiv verksamhet och avdragsgrundande inkomst. Kontrollera gränserna 35 procent och tio prisbasbelopp.')
  }
  return Math.floor(Math.max(0, R38 - pensionExempt) * 2426 / 10000)
}

function checkLoss(input: NECompletionInput, year: number, loss: number, errors: string[], warnings: string[]) {
  const { R45 = 0, R46 = 0, R24 = 0, lossStartYear, artisticLoss, capitalLoss = 0 } = input
  if (R45 + R46 > loss) errors.push('R45 och R46 överstiger tillgängligt underskott.')
  if (R46 !== capitalLoss) errors.push('Stäm av R46 mot underskottet som utnyttjas i kapital före kvotering.')
  if (!R45) return
  // IL 62 kap. 2–4 §§. Artistic activity has a separate test, including
  // a restriction on losses carried forward from earlier years.
  if (input.category === 'passive') errors.push('Allmänt avdrag i R45 kräver aktiv näringsverksamhet.')
  if (artisticLoss !== undefined && artisticLoss > 0) {
    if (lossStartYear !== undefined || R45 > artisticLoss || R45 > Math.max(0, loss - R24)) {
      errors.push('Kontrollera R45 för konstnärlig verksamhet. Använd årets avdragsgilla underskott och lämna startår för nystartad verksamhet tomt.')
    }
    warnings.push('Kontrollera verksamhetens inriktning och intäkterna under året och de tre föregående åren enligt 62 kap. 4 § inkomstskattelagen.')
  } else {
    if (lossStartYear === undefined || lossStartYear > year || year - lossStartYear > 4 || R45 > 100_000) {
      errors.push('För R45 vid nystart krävs startår. Gränsen är 100 000 kr per år under de fem första beskattningsåren.')
    }
    warnings.push('Kontrollera tidigare liknande verksamhet, närståendeförvärv och fastighetsval innan du gör avdrag för nystart i R45.')
  }
}

/** One shared calculation for editing, server-side review and SRU export.
 * Inputs contain no calculated rows and never change posted transactions. */
export function completeNE(declaration: BookedNE, values: unknown): NECompletion {
  const parsed = neCompletionSchema.safeParse(values)
  const input: NECompletionInput = parsed.success ? parsed.data : {}
  const errors: string[] = []
  const warnings: string[] = []
  if (!parsed.success) errors.push('Felaktigt NE-underlag. Kontrollera fält, tecken och hela kronor.')
  const year = Number(declaration.fiscalYear.end.slice(0, 4))
  checkBooks(declaration, input, errors)
  checkAnswers(input, year, errors, warnings)
  checkSharing(declaration, input, errors)
  const R12 = input.shareSource === 'jointOnly' ? 0 : declaration.rutor.R11
  const adjusted = calculateAdjustments(R12, {
    r13: input.R13, r14: input.R14, r15: input.R15, r16: input.R16,
    r18: input.R18, r19: input.R19, r20: input.R20, r22: input.R22,
    r23: input.R23, r24: input.R24, r25: input.R25, r26: input.R26, r27: input.R27, r28: input.R28,
  })
  const { R29 } = adjusted
  if (adjusted.R28 && R29 < 0) errors.push('R28 får inte skapa ett underskott. Räkna om överskottet efter ändringarna i R12–R27.')
  const { R30 = 0, R32 = 0, R34 = 0, R36 = 0, R37 = 0, R38 = 0,
    R40 = 0, R41 = 0, R44 = 0, R45 = 0, R46 = 0 } = input

  // IL 33 kap. 3–7 §§. No time-based allocation in the first year with
  // a zero opening basis. Never use an unadjusted annual rate otherwise.
  const regularYear = declaration.fiscalYear.start === year + '-01-01'
  if ((input.otherNegativeCapital ?? 0) > 0) errors.push('Övriga negativa kapitalunderlag ska ha minustecken.')
  if ((input.allocationCapital ?? 0) < 0 && input.otherNegativeCapital === undefined) {
    errors.push('Ange summan av övriga negativa kapitalunderlag, eller noll om du inte har några.')
  }
  if (!regularYear && (input.allocationCapital || input.savedAllocation || R30)) {
    errors.push('Räntefördelning för ett avvikande räkenskapsår behöver tidsjusteras separat.')
  }
  const allocation = calculateAllocation({
    slrRate: rates[year] ?? 0,
    kapitalunderlag: regularYear ? input.allocationCapital ?? 0 : 0,
    otherNegativeCapital: input.otherNegativeCapital,
    savedAllocation: input.savedAllocation,
    surplus: input.ceased ? R29 + R32 + R37 : R29,
    desiredAmount: R30,
  })
  const R31 = allocation.item?.ne_ruta === 'R31' ? allocation.item.amount : 0
  if (R30 !== allocation.balance.used) {
    errors.push('R30 överstiger justerat överskott eller tillgängligt fördelningsbelopp efter kvittning.')
  }
  const savedAllocationClosing = input.ceased ? 0 : allocation.balance.closing
  const R33 = R29 - R30 + R31 + R32
  const R35 = R33 - R34
  const expansionClosing = checkReserves(input, R33, R35, errors)
  const R39 = pensionTax(input, year, errors)
  const R42 = R35 - R36 + R37 - R38 - R39 + R40 - R41
  const { employerPaidIncome: income = 0, employerPaidCosts: costs = 0 } = input
  if (input.employerPaidIncome === undefined && (input.category === 'full' || input.category === 'reduced')) {
    errors.push('Ange de intäkter som uppdragsgivaren betalat arbetsgivaravgifter för, eller noll om de saknas.')
  }
  if (income && input.employerPaidCosts === undefined) errors.push('Ange kostnader som hör till uppdragen med arbetsgivaravgifter, även om kostnaden är noll.')
  if (costs && !income) errors.push('Ange intäkter där uppdragsgivaren betalat arbetsgivaravgifter innan du anger tillhörande kostnader.')
  if (income) warnings.push(`Redovisa ${income} kr i intäkter och ${costs} kr i kostnader vid INK1 punkt 10.5. Stäm av fördelningen av gemensamma kostnader.`)
  const ceiling = !input.category || input.category === 'none' ? 0 : calculateEgenavgifter({
    surplusBeforeEgenavgifter: R42 - Math.max(0, income - costs),
    category: input.category === 'reduced' ? 'pensioner' : input.category,
  }).amount
  const R43 = input.R43 ?? ceiling
  if (R43 > ceiling) errors.push('R43 får högst vara ' + ceiling + ' kr för vald avgiftskategori och R42.')
  if (R44) warnings.push('Kontrollera att sjukpenningen i R44 inte redan ingår i resultatet i R29.')
  const beforeLoss = R42 - R43 + R44
  checkLoss(input, year, Math.max(0, -beforeLoss), errors, warnings)
  const result = beforeLoss + R45 + R46
  const rows = { R12, ...adjusted, R30, R31, R32, R33, R34, R35, R36, R37, R38, R39, R40, R41,
    R42, R43, R44, R45, R46, R47: Math.max(0, result), R48: Math.max(0, -result) }
  if ([...Object.values(rows), savedAllocationClosing, expansionClosing].some(value =>
    !Number.isSafeInteger(value) || Math.abs(value) > MAX_AMOUNT)) {
    errors.push('Beräknade belopp i NE måste rymmas inom tolv siffror i hela kronor.')
  }
  const passive = input.category === 'passive'
  const ink1 = [
    R30 && 'R30 till 11.1', R31 && 'R31 till 11.2', R36 && 'R36 till 12.1', R37 && 'R37 till 12.2',
    R38 && 'underlaget för särskild löneskatt till 10.6', R45 && 'R45 till 14.1',
    rows.R47 && (passive ? 'R47 till 10.3' : 'R47 till 10.1'),
    rows.R48 && (passive ? 'R48 till 10.4' : 'R48 till 10.2'),
  ].filter(Boolean)
  if (ink1.length) warnings.push('Stäm av mot INK1 och för över ' + ink1.join(', ') + '.')
  return { input, rows, errors, warnings, ready: errors.length === 0, savedAllocationClosing, expansionClosing }
}
