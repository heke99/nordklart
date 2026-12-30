// Test double for the provider's HTTP interface. No relay and no storage of any message body.
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
const counters = new Map()
// Only hold the application's synthetic reminder links for the designated test recipients in memory.
// Store no payload in any file and never follow a supplied origin.
const actions = new Map()
function pdfHeader(content) {
  if (typeof content === 'string') return Buffer.from(content.slice(0, 12), 'base64').toString('ascii')
  if (content?.type === 'Buffer' && Array.isArray(content.data))
    return Buffer.from(content.data.slice(0, 8)).toString('ascii')
  return ''
}
export function respond(message) {
  const to = [message.to, message.cc, message.bcc].flat().filter(Boolean)
  const local =
    to.length > 0 &&
    to.every((s) => typeof s === 'string' && /^[a-z0-9._+-]+@audit[.]example[.]org$/i.test(s))
  const fail = !local || to.some((s) => s.split('@')[0].includes('fail'))
  const group = local && /^lab[a-z0-9]+@audit[.]example[.]org$/.test(to[0]) ? to[0].split('@')[0] : 'other'
  const state = counters.get(group) ?? { accepted: 0, refused: 0, pdfs: 0, subjects: 0, body: 0 }
  state[fail ? 'refused' : 'accepted']++
  if (message.attachments?.some((a) => pdfHeader(a.content).startsWith('%PDF-'))) state.pdfs++
  if (!fail && /^labjobs[0-9]*x[a-z]+$/.test(group)) {
    const href = message.text?.match(/\/invoice-action\/[a-zA-Z0-9_-]+/)?.[0]
    const balance = message.text
      ?.match(/Att betala: +([0-9\s.,]+)/)?.[1]
      ?.replace(/\s/g, '')
      .replace(',', '.')
    if (href && Number.isFinite(Number(balance))) actions.set(group, { href, amount: Number(balance) })
  }
  if (message.subject?.length > 0) state.subjects++
  if (message.html?.length > 0 || message.text?.length > 0) state.body++
  counters.set(group, state)
  return fail
    ? [422, { name: 'validation_error', message: 'Simulated local rejection', statusCode: 422 }]
    : [200, { id: randomUUID() }]
}
export const mailbox = () =>
  createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json')
    if (req.method === 'GET' && /^\/action\/labjobs[0-9]*x[a-z]+$/.test(req.url))
      return res.end(JSON.stringify(actions.get(req.url.slice(8)) ?? null))
    if (req.method === 'GET' && /^\/counts\/lab[a-z0-9]+$/.test(req.url))
      return res.end(JSON.stringify(counters.get(req.url.slice(8)) ?? null))
    if (req.method !== 'POST' || req.url !== '/emails') return res.writeHead(404).end('{}')
    try {
      const parts = []
      for await (const chunk of req) parts.push(chunk)
      const [status, data] = respond(JSON.parse(Buffer.concat(parts).toString('utf8')))
      res.writeHead(status).end(JSON.stringify(data))
    } catch {
      res.writeHead(400).end('{}')
    }
  })
if (process.argv[2] === '--listen') mailbox().listen(58438, '127.0.0.1')
