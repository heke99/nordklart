// The isolated gateway and its driver share a temporary marker. Only these
// local lookup paths can be interrupted. Never record query strings or bodies.
import { existsSync, readFileSync } from 'node:fs'

export function socketFault(marker) {
  let previous
  let count = 0
  return (req, res) => {
    if (!existsSync(marker)) return false
    let test
    try {
      test = readFileSync(marker, 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return false
      throw error
    }
    const [, target, mode] = test.split(':')
    const path = req.url.split('?')[0]
    const endpoint = {
      user: '/auth/v1/user',
      feature: '/rest/v1/rpc/company_feature_access',
      suppliers: '/rest/v1/supplier_invoices',
      accounts: '/rest/v1/chart_of_accounts',
      journal: '/rest/v1/journal_entries',
      membership: '/rest/v1/agency_members',
      selection: '/rest/v1/user_preferences',
    }[target]
    if (path !== endpoint || req.method !== (target === 'selection' ? 'POST' : 'GET')) return false
    if (!['once', 'always', 'http'].includes(mode)) return false
    if (test !== previous) {
      previous = test
      count = 0
    }
    count++
    console.log('audit-lookup', test, req.method, count)
    if (mode === 'once' && count !== 1) return false
    if (mode === 'http') res.writeHead(503, { 'Content-Type': 'application/json' }).end('{"message":"local service unavailable"}')
    else res.destroy()
    return true
  }
}
