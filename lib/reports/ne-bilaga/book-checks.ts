import { roundOre } from '@/lib/money'
import type { NEBalanceRutor } from './types'

export interface NEBookChecks {
  k1Errors: string[]
  k1Confirm: string[]
  confirm: string[]
  adjustments: { R13: number; R14: number }
  outstanding: boolean
  k1Balance: NEBalanceRutor
}

// Keep öre until all accounts have reached their final line. Ordinary NE
// (NE_EJ_K1) and the simplified statement do not have identical B rows.
export function checkLedger(nets: ReadonlyMap<string, number>, names: ReadonlyMap<string,string>) {
  const confirm: string[] = []
  const k1Confirm: string[] = []
  const k1Errors: string[] = []
  const namesOf = (numbers: string[]) => numbers.join(', ')
  const active = [...nets].filter(([,n]) => roundOre(n) !== 0).map(([a]) => a)
  const holdings = active.filter(a => /^(13[015]|18[018])/.test(a))
  if (holdings.length) {
    confirm.push(`Konto ${namesOf(holdings)}. Privata aktier ska bokas som uttag före godkännande. Styrk att innehaven får ingå enligt 13 kap. 7 § IL, till exempel andelar i en kooperativ förening.`)
  }
  const development = active.filter(a => /^101/.test(a))
  if (development.length && active.some(a => /^38/.test(a) && Number(nets.get(a)) < 0)) {
    k1Errors.push(`Kontrollera ${namesOf(development)} mot aktiverat arbete på 38-konto. Egenutvecklade immateriella tillgångar får inte aktiveras i K1. Rätta bokföringen innan du fortsätter.`)
  } else if (development.length) {
    k1Confirm.push(`Kontrollera att ${namesOf(development)} enbart avser förvärvade immateriella tillgångar som får ingå enligt K1.`)
  }
  if (active.some(a => /^(21|22)/.test(a))) {
    k1Errors.push('B11 och B12 måste vara tomma. Stäm av överavskrivningar mot tillgångarnas värden och rätta kvarvarande reserver och avsättningar före K1.')
  }
  const advances = active.filter(a => /^148/.test(a))
  if (advances.length) {
    k1Confirm.push(`Kontrollera ${namesOf(advances)} per förskott. B8 förutsätter mer än 5 000 kr före påbörjad leverans eller delprestation. Rätta felklassificerade belopp före godkännande.`)
    if (advances.some(a => roundOre(nets.get(a)!) <= 5000)) {
      k1Errors.push('Stäm av kvarstående förskott på 148-konto. Ett förskott på högst 5 000 kr ska inte ligga kvar som lager eller fordran i K1.')
    }
  }
  const overdraft = active.filter(a => /^19[2-9]/.test(a) && nets.get(a)! < 0)
  if (overdraft.length) confirm.push(`Bekräfta att det negativa banksaldot på ${namesOf(overdraft)} är en utnyttjad kredit enligt avtal. Beloppet visas i B13.`)
  if (active.some(a => /^391[1-3]$/.test(a))) {
    confirm.push('Kontrollera momsen per hyresavtal. Använd separata konton för momsfri hyra eller arrende (3911–3912) och frivilligt beskattad hyra (3913).')
  }
  if (active.includes('3981')) confirm.push('Stäm av att EU-bidrag på 3981 saknar momspliktig motprestation och därför ingår i R2.')
  const benefits = active.filter(a => isOwnerBenefit(a,names.get(a)))
  if (benefits.length) confirm.push(`Stäm av att ${namesOf(benefits)} enbart avser företagarens bil- eller bostadsförmån i R3.`)
  const outstanding = active.some(a => /^(1|2[1-9])/.test(a))
  const adjustments = {
    R13: Math.max(0, Math.trunc(roundOre(nets.get('6982') ?? 0))),
    R14: Math.max(0, Math.trunc(roundOre(-(nets.get('8314') ?? 0)))),
  }
  return { confirm, k1Confirm, k1Errors, outstanding, adjustments }
}

export function isOwnerBenefit(number: string, name?: string) {
  // A custom chart may reuse 3200. The number alone can also mean VMB sales.
  const text = name?.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim() ?? ''
  return /^3/.test(number) && /^(?:egen\s+)?(?:bil|bostads)[ -]?forman(?:\b|er\b)/i.test(text)
}

export function statementBalanceRow(number: string, net: number, simplified: boolean) {
  if (/^19[2-9]/.test(number) && net < 0) return {row:'B13',asset:false} as const
  if (number === '2650' && net > 0) return {row:'B8',asset:true} as const
  if (!simplified) return
  if (/^148/.test(number) && net > 5000) return {row:'B8',asset:true} as const
  if (/^(2650|2710|273[01])$/.test(number) && net < 0) return {row:'B14',asset:false} as const
}

// Before closing, both forms of annual accounts are still possible. Identify
// consequences of choosing K1, including the effect of staged adjustments.
export function soleTraderReview(
  rows: ReadonlyArray<{ account_number: string; account_name: string; closing_debit: number; closing_credit: number }>,
  staged: ReadonlyArray<{ account_number: string; debit_amount: number; credit_amount: number }>,
) {
  const nets = new Map(rows.map(row => [row.account_number, roundOre(row.closing_debit - row.closing_credit)]))
  const names = new Map(rows.map(row => [row.account_number, row.account_name]))
  for (const line of staged) {
    const current = nets.get(line.account_number) ?? 0
    nets.set(line.account_number, roundOre(current + line.debit_amount - line.credit_amount))
  }
  return beforeClosing(checkLedger(nets, names))
}

export function beforeClosing(checks: Pick<NEBookChecks, 'k1Errors' | 'k1Confirm' | 'confirm'>) {
  return [
    ...checks.k1Errors.map(message => 'Hinder för förenklat årsbokslut (K1). ' + message),
    ...checks.k1Confirm.map(message => 'Vid förenklat årsbokslut (K1). ' + message),
    ...checks.confirm,
  ]
}
