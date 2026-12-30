'use client'

export function SessionUnavailable() {
  return (
    <section role="alert" className="mx-auto max-w-lg space-y-4 p-8">
      <h1 className="text-xl font-semibold">Inloggningstjänsten svarar inte just nu</h1>
      <p>Vi kunde inte kontrollera din inloggning. Försök igen om en stund.</p>
      <button type="button" className="rounded-lg border px-4 py-2" onClick={() => window.location.reload()}>
        Försök igen
      </button>
    </section>
  )
}
