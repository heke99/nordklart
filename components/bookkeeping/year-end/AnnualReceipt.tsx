const messages: Record<string, string> = {
  uploaded: 'Uppladdad för signering. Inget mottagningsbesked ännu. Kontrollera signeringen hos Bolagsverket.',
  inkommen: 'Inkommen till Bolagsverket. Registrering återstår.',
  forelagd: 'Föreläggande från Bolagsverket. Läs brevet och komplettera enligt anvisningarna.',
  komplettering: 'Komplettering inkommen till Bolagsverket. Registrering återstår.',
  registrerad: 'Bolagsverket har registrerat årsredovisningen.',
  avslutad: 'Avslutad utan registrering. Kontrollera beslutet hos Bolagsverket innan du gör en rättelse.',
  unavailable: 'Inlämningsstatus kunde inte hämtas. Läs in sidan igen eller kontrollera ärendet hos Bolagsverket.',
}

export interface AnnualReceiptDetails {
  version_number: number
  idnummer: string | null
  registered_at: string | null
}

const registrationTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Stockholm',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
})

export function AnnualReceipt({ status, receipt }: {
  status?: string | null
  receipt?: AnnualReceiptDetails | null
}) {
  if (!status || !messages[status]) return null
  const registeredAt = status === 'registrerad' && receipt?.registered_at
    ? new Date(receipt.registered_at)
    : null
  return (
    <section aria-label="Inlämningsstatus" className="rounded-lg border p-4">
      <h2 className="font-medium">Inlämningsstatus hos Bolagsverket</h2>
      <p role="status">{messages[status]}</p>
      {receipt && status !== 'unavailable' && (
        <div className="mt-1 break-words text-sm text-muted-foreground">
          <p>Version {receipt.version_number} · {receipt.idnummer ? `Handling ${receipt.idnummer}` : 'Handlingsnummer saknas'}</p>
          {status === 'registrerad' && (
            registeredAt && Number.isFinite(registeredAt.getTime()) ? (
              <p>Registreringstid <time dateTime={registeredAt.toISOString()}>{registrationTime.format(registeredAt)}</time> (svensk tid)</p>
            ) : <p>Registreringstid saknas. Kontrollera kvittensen hos Bolagsverket.</p>
          )}
        </div>
      )}
    </section>
  )
}
