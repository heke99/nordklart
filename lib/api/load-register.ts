export async function loadRegister<T>(
  table: 'customers' | 'suppliers' | 'articles',
  companyId: string,
  signal: AbortSignal,
  archived = false,
) {
  try {
    const response = await fetch('/api/' + table + (archived ? '?archived=1' : ''), { signal })
    if (!response.ok) return null
    const { data } = await response.json()
    if (!Array.isArray(data) || data.some(row => row.company_id !== companyId)) return null
    return data as T[]
  } catch {
    return null
  }
}
