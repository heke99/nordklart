// UUID filters are encoded in the request URL. Limit each request and
// avoid opening an unbounded number of simultaneous database connections.
export async function agencyBatches<T>(ids: string[], read: (batch: string[]) => Promise<T>): Promise<T[]> {
  const results: T[] = []
  for (let i = 0; i < ids.length; i += 100) {
    results.push(await read(ids.slice(i, i + 100)))
  }
  return results
}

type Client = { company_name?: string | null; agency_id?: string | null; company_id?: string | null }

export function mergeAgencyClients<T extends Client>(groups: T[][]): T[] {
  if (groups.length < 2) return groups[0] ?? []
  const collator = new Intl.Collator('sv-SE')
  return groups.flat().sort((a, b) =>
    collator.compare(a.company_name ?? '', b.company_name ?? '') ||
    collator.compare(a.agency_id ?? '', b.agency_id ?? '') ||
    collator.compare(a.company_id ?? '', b.company_id ?? ''))
}

// Rows can move between the two independently paged reads. Compare identities,
// not just counts, and retry only the affected batch once. Never expose a row
// that is no longer an active engagement on the last completed read.
export async function confirmedAgencyClients<
  T extends { agency_id: string; company_id: string },
  H extends { agency_id: string; company_id: string; status: string },
>(read: () => Promise<[T[], H[]]>) {
  async function snapshot() {
    const [overview, history] = await read()
    const active = new Set(history.filter(link => link.status === 'active')
      .map(link => `${link.agency_id}:${link.company_id}`))
    const clients = overview.filter(row => active.has(`${row.agency_id}:${row.company_id}`))
    return { clients, history, complete: clients.length === overview.length && clients.length === active.size }
  }
  const first = await snapshot()
  return first.complete ? first : snapshot()
}
