import { z } from 'zod'
import { disclosureText } from './disclosure-checks'
import { assessFramework, FrameworkAssessmentSchema } from './framework-assessment'
import type { ArsredovisningData } from './types'

export const K3_SCOPE_DESCRIPTION =
  'Mindre fristående privata aktiebolag som redovisar i kronor, använder anskaffningsvärde enligt kapitel 11 och tillämpar fortlevnadsprincipen. ' +
  'Koncernförhållanden, utlandsfilialer, aktierelaterade förvärv, sammansatta instrument, andra kryptotransaktioner än enstaka betalningar, ' +
  'aktivering av eget utvecklingsarbete och frivillig kassaflödesanalys ingår inte. ' +
  'Vid övergång till K3 visas tidigare fastställda jämförelsetal utan omräkning.'

const flag = z.boolean().nullish()
const note = z.string().trim().max(10000).nullish()

// Partial answers can be saved while working on a draft. Only affirmative
// reviews and complete, period-specific texts can pass the checks below.
export const K3ReviewSchema = z.object({
  first_application: flag,
  opening_balance_reviewed: flag,
  components_reviewed: flag,
  deferred_tax_reviewed: flag,
  adjustments_booked: flag,
  disclosures_reviewed: flag,
  supported_scope_confirmed: flag,
  control_balance: z.enum(['not_required', 'required', 'prepared']).nullish(),
  ownership_and_changes: note,
  accounting_policies: note,
  transition_reliefs: note,
  transition_changes: note,
  deferred_tax_disclosure: note,
  additional_disclosures: note,
}).strict()

export type K3Review = z.infer<typeof K3ReviewSchema>
export function k3Disclosure(text?: string | null) {
  return disclosureText(text?.replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, ''))
}

export function k3ReviewIssues(data: ArsredovisningData): string[] {
  if (data.accounting_framework !== 'k3') return []
  const issues: string[] = []
  const review = K3ReviewSchema.safeParse(data.k3_review).data
  const assessment = FrameworkAssessmentSchema.safeParse(data.framework_assessment).data
  const decision = assessment && assessFramework(assessment)
  if (!assessment?.history || assessment.entity !== 'private_ab' || decision?.size !== 'small' ||
      assessment.groupRole !== 'standalone' || assessment.preparesGroupAccounts || assessment.hasConsolidatingParent ||
      assessment.regulatedMarket !== false || assessment.specialRegulated !== false) {
    issues.push('Kontrollera företagsform, storlek, marknad och koncern. K3 kan här färdigställas för mindre fristående privata aktiebolag enligt årsredovisningslagen.')
  }
  if (!decision?.version || decision.version !== data.framework_version || decision.auditRequired == null ||
      assessment?.periodStart !== data.fiscal_period.period_start || assessment.periodEnd !== data.fiscal_period.period_end ||
      assessment.articlesRequireAudit == null || assessment.registeredAuditorAtYearEnd == null ||
      (!assessment.articlesRequireAudit && !assessment.registeredAuditorAtYearEnd && assessment.voluntaryAuditorForYear == null)) {
    issues.push('Slutför bedömningen av regelversion och revisionskrav för räkenskapsåret.')
  }
  if (assessment?.foreignBranch || assessment?.shareBasedPurchases || assessment?.compoundInstruments || assessment?.crypto === 'other') {
    issues.push('Utländsk filial, aktierelaterade förvärv, sammansatta instrument eller särskilda kryptotransaktioner kräver separat K3-granskning.')
  }
  if (decision?.version === 'new' && assessment &&
      (assessment.foreignBranch == null || assessment.shareBasedPurchases == null || assessment.compoundInstruments == null ||
        !assessment.crypto || (assessment.history === 'established' &&
          (assessment.materialDeferredTax == null || assessment.buildingRevenuePercent == null)))) {
    issues.push('Komplettera bedömningen av särskilda transaktioner, byggnadsintäkter och uppskjuten skatt för den nya regelversionen.')
  }
  if (!review) return [...issues, 'Spara en K3-granskning för det här räkenskapsåret.']
  if (review.supported_scope_confirmed !== true) issues.push('Bekräfta att bolaget och transaktionerna ryms inom det K3-stöd som beskrivs.')
  if (review.first_application == null || (assessment?.history === 'first' && !review.first_application) ||
      (assessment?.history !== 'first' && assessment?.priorK2 == null)) {
    issues.push('Kontrollera tidigare regelverk och om K3 tillämpas för första gången.')
  }
  // 35.1 normally bars reuse. BFNAR 2025:3 commencement provision 2
  // permits it for a mandatory switch caused by the new K2 restrictions.
  if (review.first_application === false && assessment?.priorK2 &&
      !(decision?.version === 'new' && decision.status === 'ineligible' && !decision.missing.length)) {
    issues.push('Återgång till K3 kräver separat prövning enligt kapitel 10 när övergångsregeln i BFNAR 2025:3 punkt 2 inte har styrkts.')
  }
  if (review.first_application || assessment?.priorK2) {
    if (!k3Disclosure(review.transition_reliefs) || !k3Disclosure(review.transition_changes)) {
      issues.push('Beskriv ändrade principer, tillämpade lättnader och eventuella ej omräknade poster vid övergång till K3. Ange uttryckligen om inga finns.')
    }
  }
  if (!review.opening_balance_reviewed) issues.push('Stäm av ingående balanser och eventuell ingångsbalansräkning enligt kapitel 35.')
  if (!review.components_reviewed) issues.push('Granska betydande komponenter, nyttjandeperioder och avskrivningar enligt kapitel 17.')
  if (!review.deferred_tax_reviewed) issues.push('Granska temporära skillnader, underskottsavdrag och uppskjuten skatt enligt kapitel 29.')
  if (!review.adjustments_booked) issues.push('Stäm av att samtliga nödvändiga K3-justeringar har bokförts i rätt period.')
  if (!review.disclosures_reviewed) issues.push('Kontrollera att alla väsentliga upplysningar finns med i förvaltningsberättelsen och noterna.')
  if (!review.control_balance) issues.push('Ange om en kontrollbalansräkning har upprättats eller måste upprättas.')
  if (!k3Disclosure(review.ownership_and_changes)) issues.push('Ange ägare över tio procent, ägarförändringar, externa faktorer och särskilda omständigheter.')
  if (!k3Disclosure(review.accounting_policies)) issues.push('Ange bolagets faktiska redovisnings- och värderingsprinciper enligt K3.')
  if ((assessment?.materialDeferredTax || data.k3_tax?.hasActivity) && !k3Disclosure(review.deferred_tax_disclosure)) {
    issues.push('Förklara den uppskjutna skatten och dess underlag. Skatt på obeskattade reserver ska inte särredovisas i juridisk person.')
  }
  return issues
}
