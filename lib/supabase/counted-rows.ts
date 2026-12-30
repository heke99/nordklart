// Use a stable, unique order and count: 'exact' on each request. A gateway
// can return fewer than 1,000 rows even when another page remains. This
// detects missing pages, duplicates and count changes, not a SQL snapshot.
export async function countedRows<T>(
  read: (range: { from: number; to: number }) => PromiseLike<{
    data: T[] | null
    count: number | null
    error: { message: string } | null
  }>,
  key: (row: T) => unknown = row => (row as { id?: unknown } | null)?.id,
): Promise<T[]> {
  const rows: T[] = []
  const seen = new Set<string>()
  let expected: number | undefined
  do {
    const { data, count, error } = await read({ from: rows.length, to: rows.length + 999 })
    if (error) throw new Error(error.message)
    if (!Array.isArray(data)) throw new Error('Svaret saknar registerdata.')
    if (count == null || !Number.isSafeInteger(count) || count < 0 ||
        (expected !== undefined && count !== expected) || rows.length + data.length > count ||
        (!data.length && rows.length < count)) {
      throw new Error('Antalet registerposter kunde inte stämmas av. Försök igen.')
    }
    expected = count
    for (const row of data) {
      const id = row && key(row)
      if (typeof id !== 'string' || !id || seen.has(id)) throw new Error('En registerpost saknar id eller är upprepad. Försök igen.')
      seen.add(id)
      rows.push(row)
    }
  } while (rows.length < expected)
  return rows
}
