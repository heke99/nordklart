// The preview RPC can fail after the initial readiness check. Show an
// actionable instruction, never a raw database error or record contents.
const instructions = new Map<string, string>([
  ['sie_balances_only', 'SIE-importen innehåller endast saldon. Ersätt importen med en komplett SIE4-fil som innehåller årets verifikationer innan du stänger året.'],
  ['customer_receivables_reconciliation', 'Stäm av kundfordringar mot öppna kundfakturor. För importerade saldon ska du även kontrollera och godkänna det historiska underlaget.'],
  ['supplier_payables_reconciliation', 'Stäm av leverantörsskulder mot öppna leverantörsfakturor. Kontrollera det historiska underlaget för importerade saldon.'],
  ['continuity_failed', 'Stäm av ingående balans mot föregående års utgående balans konto för konto. Kontrollera också att en ersatt SIE-fil inte har tappat ingående balans.'],
  ['tax_adjustments', 'Skattejusteringarna har ändrats. Granska dem och beräkna om bolagsskatten.'],
  ['tax_review_required', 'Granska skatteunderlaget och bekräfta de uppgifter som saknas innan du stänger året.'],
  ['corporate_tax', 'Stäm av bokförd skatt mot årets beräknade bolagsskatt. Uppdatera bokslutsförslaget och försök igen.'],
  ['profit_disposition', 'Granska och godkänn resultatdispositionen mot det aktuella resultatet och fritt eget kapital.'],
])

export function previewBlockerMessage(error: unknown): string | undefined {
  if (!(error instanceof Error)) return
  const match = /^YE_READINESS_BLOCKED: ([a-z0-9_]+)$/.exec(error.message)
  if (match) return instructions.get(match[1]) ??
    'En bokslutskontroll stoppar förhandsgranskningen. Läs in kontrollerna på nytt och åtgärda de markerade punkterna.'
}
