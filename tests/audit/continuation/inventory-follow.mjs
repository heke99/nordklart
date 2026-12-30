import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { repo } from '../inventory.mjs'

const key = (r) => JSON.stringify(r.slice(0, 6))
const supported = new Set(['switch', 'combobox', 'button', 'tab', 'checkbox'])
const reason = new Map([
  ['/pending', 'Räkneverket ändrades. Jämför först med en tom flik och sedan med tre avvisade.'],
  ['/reports/grundbok', 'Ett laddningsläge. Kontrollera laddningsstatus och nästa aktiva val efter avbrott.'],
  ['/transactions', 'Två bankrader blev 19. Prova samma filter även med 0, 1 och 2 rader.'],
  ['/bookkeeping', 'Förslaget till verifikationsnummer tillkom. Kontrollera nästa nummer efter bokning.'],
  [
    '/settings/salary',
    'Kontrollera igen observerades på mobil i andra urvalet. Prova även dator när kontrollen erbjuds.',
  ],
  [
    '/settings/[[...section]]',
    'Bolagsvalen fanns i separat bolagsvy. Prova även i den öppnade inställningsdialogen på mobil.',
  ],
])
export function compareSamples(first, second) {
  const current = new Map()
  for (const r of second) {
    const k = key([...r.slice(0, 3), ...r.slice(5, 8)])
    current.set(k, (current.get(k) ?? 0) + 1)
  }
  const diff = []
  for (const r of first.filter((r) => supported.has(r[4]))) {
    const k = key(r),
      n = Number(r[15]),
      found = current.get(k) ?? 0
    if (!Number.isSafeInteger(n) || n < 1) throw Error('Missing multiplicity')
    current.set(k, Math.max(found - n, 0))
    if (found < n)
      diff.push([
        ...r.slice(0, 6),
        n - found,
        reason.get(r[0]) ?? 'Öppna samma vy med samma data och kontrollera läget.',
      ])
  }
  const extra = [...current.values()].reduce((n, k) => n + k, 0)
  return { diff, extra, matched: second.length - extra }
}

function resolveTarget(target, routes) {
  const match = routes.find((r) => r[0] === target)
  if (match) return match
  const segments = target.split('/')
  const candidates = routes.filter(([path]) => {
    const shape = path.split('/')
    return (
      shape.length === segments.length &&
      shape.every((s, i) => s === segments[i] || (/^\[\w+\]$/.test(s) && !!segments[i]))
    )
  })
  return candidates.length === 1 ? candidates[0] : null
}

export function linkTargets(first, pages, methods) {
  const source = new Map()
  for (const r of first.filter((r) => r[4] === 'a')) {
    const k = r[6],
      s = source.get(k) ?? { n: 0, areas: new Set(), roles: new Set(), empty: 0 }
    s.n += Number(r[15])
    s.areas.add(r[0])
    s.roles.add(r[1])
    if (r[8] === 'nej') s.empty += Number(r[15])
    source.set(k, s)
  }
  return [...source.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'sv'))
    .map(([path, s]) => {
      const base = [path, s.n, s.areas.size, [...s.roles].sort().join(', '), s.empty]
      if (path === 'extern') return [...base, 'Extern', '—', 'Utanför intern mappning']
      if (
        ['/docs/arkivplan-mall.md', '/docs/systemdokumentation-mall.md'].includes(path) &&
        existsSync(join(repo, 'public', path))
      )
        return [...base, 'Fil', path, 'Finns i källträdet']
      if (path.startsWith('/api/')) {
        const m = resolveTarget(
          path,
          methods.filter((r) => r[1] === 'GET'),
        )
        if (m)
          return [...base, 'GET', m[0], Number(m[4]) ? 'Svar i metodtabellen' : 'Metoden saknar eget svar']
      } else {
        const p = resolveTarget(path, pages)
        if (p)
          return [
            ...base,
            'Sidmall',
            p[0],
            Number(p[2]) > 0 || p[5] === 'PASS'
              ? 'Tidigare visningsprov godkänt för mallen'
              : 'Utan tidigare godkänd visning av mallen',
          ]
      }
      return [...base, 'Utred', '—', 'Ingen entydig matchning']
    })
}
