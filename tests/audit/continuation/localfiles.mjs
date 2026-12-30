// Memory-only byte roundtrip for generated documents in the loopback lab.
// No durable storage, expiring links, production access policy or real signing.
import { randomUUID } from 'node:crypto'
const files = new Map()
const valid = (key) => /^documents\/[a-f0-9-]{36}\/\d+_[\w.-]{1,140}$/.test(key)
export async function serveFiles(req, res) {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname
  const send = (status, data) =>
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data))
  if (req.method === 'GET' && pathname === '/storage/v1/bucket/documents')
    return send(200, { id: 'documents', name: 'documents', public: false })
  const read = async () => {
    let length = 0
    const chunks = []
    for await (const part of req) {
      length += part.length
      if (length > 2 * 1024 * 1024) throw Error('Local file too large')
      chunks.push(part)
    }
    return Buffer.concat(chunks)
  }
  if (req.method === 'DELETE' && pathname === '/storage/v1/object/documents') {
    const paths = JSON.parse((await read()).toString()).prefixes
    if (!Array.isArray(paths) || !paths.every(valid)) return send(400, { error: 'Lab object required' })
    return send(
      200,
      paths.filter((p) => files.delete(p)).map((name) => ({ name })),
    )
  }
  const match = pathname.match(/^\/storage\/v1\/object\/(?:(sign|authenticated)\/)?documents\/(.*)$/)
  const key = match?.[2]
  if (!key || !valid(key)) return send(404, { error: 'Lab path only' })
  if (req.method === 'POST' && !match[1]) {
    if (files.has(key)) return send(409, { error: 'Duplicate' })
    if (files.size >= 80) return send(413, { error: 'Lab full' })
    const type = req.headers['content-type'] || 'application/octet-stream'
    let bytes = await read()
    let mime = type
    if (type.startsWith('multipart/form-data')) {
      const form = await new Response(bytes, { headers: { 'content-type': type } }).formData()
      const file = [...form.values()].find((x) => typeof x !== 'string')
      mime = file.type
      bytes = Buffer.from(await file.arrayBuffer())
    }
    const id = randomUUID()
    files.set(key, { bytes, mime })
    return send(200, { Key: 'documents/' + key, Id: id })
  }
  const obj = files.get(key)
  if (!obj) return send(404, { error: 'Missing' })
  if (req.method === 'POST' && match[1] === 'sign') {
    await read()
    return send(200, { signedURL: '/object/sign/documents/' + key + '?lab=1' })
  }
  if (req.method === 'GET')
    return res
      .writeHead(200, {
        'content-type': obj.mime,
        'content-length': obj.bytes.length,
        'access-control-allow-origin': 'http://127.0.0.1:3420',
      })
      .end(obj.bytes)
  return send(405, { error: 'Unsupported' })
}
