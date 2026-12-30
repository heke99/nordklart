// A native GET reloads the current agency route even before hydration.
export function AgencyUnavailable({ clients = false }: { clients?: boolean }) {
  return (
    <section role="alert" className="mx-auto max-w-lg space-y-4 p-8">
      <h1 className="text-xl font-semibold">
        {clients ? 'Vi kunde inte läsa kundlistan' : 'Vi kunde inte läsa din byråtillhörighet'}
      </h1>
      <p>Försök att ladda om sidan om en stund.</p>
      <form method="get">
        <button type="submit" className="rounded-lg border px-4 py-2">Försök igen</button>
      </form>
    </section>
  )
}
