import type { KassaflodesAnalysisSummary } from '@/lib/bokslut/arsredovisning/types'

/** One presentation for the report screen, standalone PDF and K3 statement.
 * The interest and dividend disclosures are included in operating cash flow. */
export function cashFlowRows({ lopande, finansierings }: KassaflodesAnalysisSummary) {
  return {
    operating: [
      { label: 'Justering för realisationsresultat', amount: lopande.justering_realisationsresultat ?? 0 },
      { label: 'Betald inkomstskatt', amount: lopande.skatt_betald },
      { label: 'Återbetald inkomstskatt', amount: lopande.skatt_aterbetald ?? 0 },
    ],
    included: [
      { label: 'Varav erhållen ränta', amount: lopande.erhallen_ranta ?? 0 },
      { label: 'Varav betald ränta', amount: lopande.betald_ranta ?? 0 },
      { label: 'Varav erhållen utdelning', amount: lopande.erhallen_utdelning ?? 0 },
    ],
    loans: finansierings.upptagna_lan == null || finansierings.amorteringar == null
      ? [{ label: 'Förändring av lån', amount: finansierings.delta_lan }]
      : [
          { label: 'Upptagna lån', amount: finansierings.upptagna_lan },
          { label: 'Amorteringar', amount: finansierings.amorteringar },
        ],
  }
}
