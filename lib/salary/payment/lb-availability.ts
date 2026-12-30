// Bankgirot's retirement of Leverantörsbetalningar and Löner. An upload
// before the final file date does not extend the final execution date.
export function bankgiroLbAvailable(
  paymentDate: string,
  today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' }),
): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(paymentDate)
    && Number.isFinite(Date.parse(paymentDate))
    && new Date(paymentDate).toISOString().slice(0, 10) === paymentDate
    && today <= '2026-12-03' && paymentDate <= '2026-12-04'
}
