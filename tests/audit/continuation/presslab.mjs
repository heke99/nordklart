// A stable number is taken from the frozen inventory, never used as a DOM selector.
import { readFileSync } from 'node:fs'
import { sql } from './suite.mjs'
const source = new URL('../../../docs/audits/system/underlag/knapp-lage.tsv', import.meta.url)
export function press(name, compare, blocked) {
  if (process.env.AUDIT_FLOW_COPY !== 'pgflow10' || !sql('show data_directory').endsWith('/pgflow10'))
    throw Error('Requires disposable local pgflow10 copy')
  const entries = readFileSync(source, 'utf8')
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((text, n) => {
      const [view, role, width, index, area, label, ready, level] = text.split('\t')
      return Object.freeze({
        view,
        role,
        width: Number(width),
        index: Number(index),
        area,
        label,
        ready,
        level,
        code: 'K' + String(n + 1).padStart(4, '0'),
      })
    })
  if (entries.length !== 1801) throw Error('Unexpected inventory')
  function target(r) {
    const root = r.view.split('/')[1]
    if (r.level === 'Utan koppling') {
      if (root === 'salary') return 'paypress'
      if (root === 'settings') return 'prefpress'
      if (['invoices', 'customers', 'articles'].includes(root)) return 'salespress'
      if (root === 'transactions') return 'bankpress'
      if (root === 'reports') return 'filepress'
      if (['bookkeeping', 'assets', 'supplier-invoices', 'suppliers', 'import'].includes(root))
        return 'bookpress'
      return 'otherpress'
    }
    if (r.level === 'Annat urval') {
      if (r.area === 'navigation') return 'sidepress'
      if (root === 'transactions') return 'bankpress'
      if (root === 'agency') return 'clientpress'
    }
    return ''
  }
  const items = entries.filter((r) => target(r) === name)
  if (!name || !items.length) throw Error('No matching entries')
  const pending = new Set(items)
  function title(item, mode, detail) {
    if (!pending.delete(item)) throw Error('Unknown or repeated item ' + item?.code)
    if (!['Klick', 'Dialog', 'Visning', 'Inaktiv', 'Simulerat', 'Hinder'].includes(mode))
      throw Error('Unknown scope')
    return [item.code, mode, item.width, item.role, item.view, detail].join(' ')
  }
  return {
    items,
    record: (item, mode, text, actual, expected = true) => compare(title(item, mode, text), actual, expected),
    skip: (item, why) => blocked(title(item, 'Hinder', 'Ej utfört'), why),
  }
}
