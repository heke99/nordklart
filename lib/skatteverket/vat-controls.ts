export interface VatControl {
  kod: string
  status: 'WARNING' | 'ERROR'
  beskrivning: string
}

export interface VatControls {
  status: 'OK' | 'WARNING' | 'ERROR'
  resultat: VatControl[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isControl(value: unknown): value is VatControl {
  return isRecord(value) &&
    typeof value.kod === 'string' && value.kod.trim().length > 0 &&
    (value.status === 'WARNING' || value.status === 'ERROR') &&
    typeof value.beskrivning === 'string' && value.beskrivning.trim().length > 0
}

/**
 * Momsdeklaration v1.0.24. A summary can exist without individual controls.
 * Use the more severe outcome when the summary and detail disagree.
 */
export function parseVatControls(data: unknown): VatControls | null {
  if (!isRecord(data) || !isRecord(data.kontrollResultat)) return null
  const { status, resultat } = data.kontrollResultat
  if (status !== undefined && status !== 'OK' && status !== 'WARNING' && status !== 'ERROR') return null
  if (status === undefined && resultat === undefined) return null
  const rows = resultat === undefined ? [] : resultat
  if (!Array.isArray(rows) || !rows.every(isControl)) return null
  const failed = status === 'ERROR' || rows.some(row => row.status === 'ERROR')
  const warned = status === 'WARNING' || rows.some(row => row.status === 'WARNING')
  return { status: failed ? 'ERROR' : warned ? 'WARNING' : 'OK', resultat: rows }
}
