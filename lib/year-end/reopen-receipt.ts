type ReopenReceipt = { id?: string; request_id?: string; status?: string }

export function confirmedReopenRequest(httpStatus: number, data?: ReopenReceipt | null) {
  if (typeof data?.id !== 'string' || !data.id.trim()) return false
  return (httpStatus === 201 && data.status === 'requested')
    || (httpStatus === 409 && data.status === 'blocked')
}

export function reopenDecision(httpStatus: number, requestId: string, data?: ReopenReceipt | null) {
  if (!requestId || data?.request_id !== requestId) return null
  if (httpStatus === 200 && data.status === 'reopened') return data.status
  if (httpStatus === 409 && (data.status === 'blocked' || data.status === 'failed')) return data.status
  return null
}
