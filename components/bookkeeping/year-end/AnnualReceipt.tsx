const messages: Record<string, string> = {
  uploaded: 'Uppladdad för signering. Inget mottagningsbesked ännu. Kontrollera signeringen hos Bolagsverket.',
  inkommen: 'Inkommen till Bolagsverket. Registrering återstår.',
  forelagd: 'Föreläggande från Bolagsverket. Läs brevet och komplettera enligt anvisningarna.',
  komplettering: 'Komplettering inkommen till Bolagsverket. Registrering återstår.',
  registrerad: 'Bolagsverket har registrerat årsredovisningen.',
  avslutad: 'Avslutad utan registrering. Kontrollera beslutet hos Bolagsverket innan du gör en rättelse.',
  unavailable: 'Inlämningsstatus kunde inte hämtas. Läs in sidan igen eller kontrollera ärendet hos Bolagsverket.',
}

export function AnnualReceipt({ status }: { status?: string | null }) {
  if (!status || !messages[status]) return null
  return (
    <section aria-label="Inlämningsstatus" className="rounded-lg border p-4">
      <h2 className="font-medium">Inlämningsstatus hos Bolagsverket</h2>
      <p role="status">{messages[status]}</p>
    </section>
  )
}
