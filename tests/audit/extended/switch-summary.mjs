// Summarize agency-switch.mjs --all with AUDIT_SWITCH_TIMING=1. Discard raw
// gateway traffic and retain only timing data and known synthetic names.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const widths = [390, 1440]
const rounds = [1, 2, 3]

export function switchReport(log) {
  const rows = []
  const counts = new Map()
  for (const line of log.split('\n')) {
    if (!line.startsWith('{')) continue
    const entry = JSON.parse(line)
    assert(!entry.failedSwitch, 'Run contains a failed switch')
    if (!('round' in entry)) continue
    const { round, width, elapsed, returnMs, navigations, switchStatus, stages,
      beforeNavigationMs, headersMs, domMs, visibleMs } = entry
    assert(rounds.includes(round) && widths.includes(width))
    const key = round + '-' + width
    const index = counts.get(key) ?? 0
    assert(index < 100, 'Extra switch')
    const mobile = width === 390
    const offset = (mobile ? 98 : 0) + 31 * (round - 1) + index * (mobile ? 98 : 1)
    const name = index === 99 ? 'Testbolag A' : 'Testkund ' + (1 + offset % 99)
    assert(entry.name === name, 'Unexpected target or order')
    assert(navigations === 1 && switchStatus === 200)
    assert(index === 0 ? returnMs === null : Number.isSafeInteger(returnMs) && returnMs >= 0)
    const timings = [beforeNavigationMs, headersMs, domMs, visibleMs]
    assert([elapsed, ...timings].every(value => Number.isSafeInteger(value) && value >= 0))
    assert(Math.abs(timings.reduce((a, b) => a + b) - elapsed) <= 2, 'Incomplete browser timings')
    const server = [stages.selection, stages.destination].map(stage => {
      const ms = stage.headers - stage.received
      assert(Number.isSafeInteger(ms) && ms >= 0)
      return ms
    })
    rows.push([round, width, name, elapsed, returnMs, navigations, ...timings, ...server])
    counts.set(key, index + 1)
  }
  assert(rows.length === 600, 'Expected three full rounds on both screens')
  const header = 'omgång bredd kund byte_ms återgång_ms navigeringar val_ms navigering_ms dom_ms synlig_ms server_val_ms server_mål_ms'
  return [header.split(' '), ...rows].map(row => row.join('\t')).join('\n') + '\n'
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  process.stdout.write(switchReport(readFileSync(process.argv[2], 'utf8')))
}
