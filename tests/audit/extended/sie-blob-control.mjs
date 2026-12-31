// Disposable loopback control. Playwright may re-fetch a response body.
// Never point this test at an application or a real download URL.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { brotliCompressSync, gzipSync } from 'node:zlib'
import { chromium } from 'playwright'

const payload = Buffer.alloc(18005)
payload.fill(Buffer.from('#TRANS 1930 {} 100 "A \x86\x84\x94"\r\n', 'latin1'))
payload.write('#FLAGGA 0\r\n#FORMAT PC8\r\n#SIETYP 4\r\n')
const counts = new Map()
function body(n) {
  const bytes = Buffer.from(payload)
  bytes.writeUInt8(48 + n, bytes.length - 1)
  return bytes
}
const server = createServer((req, res) => {
  if (!req.url.startsWith('/export/')) {
    res.writeHead(200, {'Content-Type': 'text/html'})
    return res.end('<!doctype html><button>Download</button>')
  }
  const n = (counts.get(req.url) ?? 0) + 1
  counts.set(req.url, n)
  if (n === 1) {
    res.writeHead(409, {'Content-Type': 'application/json'})
    return res.end(JSON.stringify({code: 'SIE_EXPORT_CHANGED'}))
  }
  const [, , codec, frame] = req.url.split('/')
  const data = body(n)
  const raw = codec === 'gzip' ? gzipSync(data) : codec === 'br' ? brotliCompressSync(data) : data
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': 'attachment; filename="export_period.se"',
    'Cache-Control': 'no-store',
    ...(codec === 'none' ? {} : {'Content-Encoding': codec}),
    ...(frame === 'fixed' ? {'Content-Length': raw.length} : {}),
  })
  if (frame === 'chunk') res.write(raw.subarray(0,16))
  res.end(frame === 'chunk' ? raw.subarray(16) : raw)
})

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
  proxy: {server:'http://127.0.0.1:9', bypass:'127.0.0.1'},
})
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const page = await browser.newPage({acceptDownloads:true})
  await page.goto(origin)
  for (const codec of ['none','gzip','br']) for (const frame of ['chunk','fixed']) for (const copy of [false,true]) {
    const path = '/export/' + [codec,frame,copy].join('/')
    await page.evaluate(({path, copy}) => {
      document.querySelector('button').onclick = async () => {
        const response = await fetch(path, {cache:'no-store', redirect:'error'})
        if (!response.ok) return
        if (copy) window.snapshot = response.clone().arrayBuffer().then(a => Array.from(new Uint8Array(a)))
        const link = document.createElement('a')
        link.href = URL.createObjectURL(await response.blob())
        link.download = 'export_period.se'
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 30000)
      }
    }, {path, copy})
    const [conflict] = await Promise.all([page.waitForResponse(origin+path), page.click('button')])
    assert.equal((await conflict.json()).code, 'SIE_EXPORT_CHANGED')
    const [response, download] = await Promise.all([
      page.waitForResponse(origin+path), page.waitForEvent('download'), page.click('button'),
    ])
    const file = await readFile(await download.path())
    assert(file.equals(body(2)))
    assert.equal(counts.get(path), 2)
    if (copy) assert(file.equals(Buffer.from(await page.evaluate(() => window.snapshot))))
    const observed = await response.body()
    const requests = counts.get(path)
    console.log([codec,frame,Number(copy),file.length,observed.length,
      Number(observed.equals(file)),requests,Number(requests > 2 && observed.equals(body(3)))].join('\t'))
  }
} finally {
  await browser.close()
  server.close()
}
