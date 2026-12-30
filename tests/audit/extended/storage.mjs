// Test double for the isolated SIE pipeline. No bucket administration or real storage service.
import { randomUUID } from 'node:crypto'
const files = new Map()
export async function serveArchive(req, res) {
  const key = new URL(req.url, 'http://127.0.0.1').pathname.replace(
    /^\/storage\/v1\/object\/(authenticated\/)?/,
    '',
  )
  if (
    !/^bank-files\/[0-9a-f-]{36}\/[0-9a-f]+\.dat$/.test(key) &&
    !/^sie-files\/[0-9a-f-]{36}\/(?:sessions\/[0-9a-f-]{36}\/[0-9a-f]+|[0-9a-f-]{36})\.se$/.test(key)
  ) {
    res.writeHead(501).end()
    return
  }
  if (req.method === 'POST' && !files.has(key)) {
    let length = 0
    const chunks = []
    for await (const part of req) {
      length += part.length
      if (length > 1000000 || files.size >= 20) {
        res.writeHead(413).end()
        return
      }
      chunks.push(part)
    }
    let bytes = Buffer.concat(chunks)
    if (req.headers['content-type']?.includes('multipart/form-data')) {
      const form = await new Response(bytes, {
        headers: { 'content-type': req.headers['content-type'] },
      }).formData()
      const file = [...form.values()].find((x) => typeof x !== 'string')
      bytes = Buffer.from(await file.arrayBuffer())
    }
    files.set(key, bytes)
    res
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ Key: key, Id: randomUUID() }))
  } else if (req.method === 'GET' && files.has(key)) {
    res.writeHead(200, { 'content-type': 'text/plain' }).end(files.get(key))
  } else res.writeHead(404).end()
}
