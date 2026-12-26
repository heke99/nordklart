import { suite, origin } from './suite.mjs'
import { read } from '../inventory.mjs'
const links = ['changelog', 'connect-claude', 'errors', 'reference', 'versioning', 'webhooks'].map(
  (s) => s + '.md',
)
for (const [group, source] of [
  ['cookbook', 'cookbook/index'],
  ['reference', 'reference'],
]) {
  const slugs = Array.from(
    read('lib/docs/content/' + source + '.ts').matchAll(/\bslug: '([a-z0-9-]+)'/g),
    (m) => m[1],
  )
  if (!slugs.length || slugs.length !== new Set(slugs).size) throw Error('Missing local docs list')
  for (const slug of slugs) links.push(group + '/' + slug + '.md')
}
await suite('redirects', async ({ check }) => {
  for (const item of [...links, 'llms-full.txt']) {
    const p = item === 'llms-full.txt' ? '/' + item : '/docs/api/' + item
    await check(
      'Dokumentation ' + item.replaceAll('-', ' '),
      p,
      'GET',
      undefined,
      (r) => [r.http, r.destination === 'https://docs.nordklart.se/' + item],
      [308, true],
      async (path) => {
        const start = performance.now()
        const r = await fetch(origin + path, { redirect: 'manual' })
        await r.arrayBuffer()
        return {
          http: r.status,
          destination: r.headers.get('location'),
          ms: Math.round(performance.now() - start),
        }
      },
    )
  }
})
