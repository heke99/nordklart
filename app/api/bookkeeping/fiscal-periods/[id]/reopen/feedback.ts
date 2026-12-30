// Reopen failures store SQLERRM. Give the same explanation on approval
// and after a reload without showing internal database messages.
export function reopenFailureMessage(status: 'blocked' | 'failed', reason?: string | null) {
  if (status === 'blocked') return 'Året är spärrat för återöppning. Ett särskilt rättelseflöde krävs.'
  switch (reason) {
    case 'YEAR_END_REOPEN_NEXT_PERIOD_HAS_ACTIVITY':
      return 'Det finns bokförda poster i nästa räkenskapsår. Kontrollera posterna innan du gör en ny begäran.'
    case 'YEAR_END_REOPEN_NEXT_PERIOD_CLOSED':
      return 'Nästa räkenskapsår är redan stängt. Kontrollera perioderna innan du gör en ny begäran.'
    case 'YEAR_END_REOPEN_REQUEST_NOT_PENDING':
      return 'Begäran är redan behandlad. Uppdatera sidan för att se beslutet.'
    default:
      return 'Återöppningen misslyckades. Uppdatera sidan och kontrollera beslutet innan du gör en ny begäran.'
  }
}
