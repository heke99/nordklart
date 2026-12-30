import { withRouteContext } from '@/lib/api/with-route-context'
import { errorResponse } from '@/lib/errors/get-structured-error'
import { NextResponse } from 'next/server'
import { getAuditLog } from '@/lib/core/audit/audit-service'
import type { AuditLogEntry, AuditAction } from '@/types'

const CSV_HEADERS = 'timestamp,action,table_name,record_id,description,old_state,new_state'

function escapeCSV(value: string | null | undefined): string {
  if (value == null) return ''
  const str = String(value)
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

function entryToCSVRow(entry: AuditLogEntry): string {
  return [
    escapeCSV(entry.created_at),
    escapeCSV(entry.action),
    escapeCSV(entry.table_name),
    escapeCSV(entry.record_id),
    escapeCSV(entry.description),
    escapeCSV(entry.old_state ? JSON.stringify(entry.old_state) : null),
    escapeCSV(entry.new_state ? JSON.stringify(entry.new_state) : null),
  ].join(',')
}

export const GET = withRouteContext('reports.audit_trail', async (request, ctx) => {
  const { supabase, companyId } = ctx
  const { searchParams } = new URL(request.url)
  const format = searchParams.get('format') || 'json'

  const filters = {
    action: (searchParams.get('action') as AuditAction) || undefined,
    table_name: searchParams.get('table_name') || undefined,
    record_id: searchParams.get('record_id') || undefined,
    from_date: searchParams.get('from_date') || undefined,
    to_date: searchParams.get('to_date') || undefined,
  }

  try {
    const csv = format === 'csv'
    const pageSize = 500
    // Resolve the initial query before sending headers. The first count is
    // the export boundary, so newer records cannot shift subsequent pages.
    const first = await getAuditLog(supabase, companyId, { ...filters, pageSize })
    const expected = first.count
    const encoder = new TextEncoder()
    let rows = first.data
    let emitted = 0
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        request.signal?.throwIfAborted()
        // PostgREST can cap a page below the requested size. Continue from
        // the actual last row. Count the tail in the same query when it can
        // fit on one page, so a late insert cannot displace an original row.
        const remaining = expected - emitted
        if (emitted) {
          const last = rows[rows.length - 1]
          const verifyRemaining = remaining <= pageSize
          const next = await getAuditLog(supabase, companyId, {
            ...filters, pageSize, verifyRemaining,
            before: { created_at: last.created_at, id: last.id },
          })
          if (verifyRemaining && next.count !== remaining) {
            throw new Error('Antalet poster i behandlingshistoriken ändrades under exporten.')
          }
          rows = next.data
        }
        if (rows.length > Math.min(pageSize, remaining) || (!rows.length && remaining > 0)) {
          throw new Error('Antalet poster i behandlingshistoriken ändrades under exporten.')
        }
        const prefix = emitted ? '' : csv ? CSV_HEADERS : '{"data":['
        const part = rows.map((row, i) => csv
          ? '\n' + entryToCSVRow(row)
          : (emitted + i ? ',' : '') + JSON.stringify(row)
        ).join('')
        emitted += rows.length
        const done = emitted === expected
        const suffix = done && !csv ? `],"count":${emitted}}` : ''
        controller.enqueue(encoder.encode(prefix + part + suffix))
        if (done) controller.close()
      },
    })
    return new NextResponse(body, {
      headers: {
        'Content-Type': csv ? 'text/csv; charset=utf-8' : 'application/json',
        'Content-Disposition': `attachment; filename="audit-trail.${csv ? 'csv' : 'json'}"`,
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (err) {
    return errorResponse(err, ctx.log, { requestId: ctx.requestId })
  }
})
