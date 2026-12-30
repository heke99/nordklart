export const PAYSLIP_DELIVERY_NOTICE = 'E-postutskick är avstängt. Ladda ner lönebeskeden som PDF från lönekörningen.'

type Recipient = {
  id: string
  employee_id: string
  employee?: { first_name: string; last_name: string } | null
}

function safePart(text: string) {
  return Array.from(text.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '_')).slice(0, 40).join('')
}

export function payslipFilename(period: string, recipient: Recipient) {
  const person = recipient.employee
  const name = person ? safePart(`${person.last_name}_${person.first_name}`) : ''
  return ['Lonespec', safePart(period), name, safePart(recipient.id)].filter(Boolean).join('_') + '.pdf'
}

export function payslipDisposition(period: string, recipient: Recipient) {
  const fallback = payslipFilename(period, { ...recipient, employee: null }).replace(/[^A-Za-z0-9._-]/g, '_')
  return `inline; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(payslipFilename(period, recipient))}`
}

export async function collectPayslips(runId: string, period: string, recipients: Recipient[]) {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  const missing: string[] = []
  for (const recipient of recipients) {
    const filename = payslipFilename(period, recipient)
    try {
      const response = await fetch(`/api/salary/runs/${runId}/payslips/${recipient.employee_id}/pdf`, { cache: 'no-store' })
      if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'application/pdf') {
        missing.push(filename)
        continue
      }
      const bytes = new Uint8Array(await response.arrayBuffer())
      const text = new TextDecoder()
      if (text.decode(bytes.subarray(0, 5)) !== '%PDF-' || !text.decode(bytes.slice(-1024)).includes('%%EOF')) {
        missing.push(filename)
        continue
      }
      zip.file(filename, bytes)
    } catch {
      missing.push(filename)
    }
  }
  return { zip, added: Object.keys(zip.files).length, missing }
}
