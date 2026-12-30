import type { SupabaseClient } from '@supabase/supabase-js'
import { maskPersonnummer, decryptPersonnummer, encryptPersonnummer, extractLast4, employeeIdentityReference, validatePersonnummer } from './personnummer'

// Earlier v1 versions wrote twelve digits. Read only validated legacy identifiers
// here so they can be reconciled without editing payroll history on read.
export function readEmployeeIdentity(stored: string) {
  const identity = /^\d{12}$/.test(stored) ? stored : decryptPersonnummer(stored)
  if (!validatePersonnummer(identity).valid) throw new Error('Ogiltigt personnummer i anställningsunderlaget')
  return identity
}

// Temporary compatibility for historical v1 rows in consumers that expect
// the encrypted representation. No database changes take place on read.
export function forPayrollCalculation(stored: string) {
  return /^\d{12}$/.test(stored) ? encryptPersonnummer(readEmployeeIdentity(stored)) : stored
}

export function employeeIdentityFields(companyId: string, value: string) {
  if (!validatePersonnummer(value).valid) throw new Error('Ogiltigt personnummer')
  return {
    personnummer: encryptPersonnummer(value),
    personnummer_last4: extractLast4(value),
    identity_reference: employeeIdentityReference(companyId, value),
  }
}

export function employeeIdentityReadable(value: string) {
  try {
    readEmployeeIdentity(value)
    return true
  } catch {
    return false
  }
}

// The unique index handles concurrent new writes. Older employees have no
// reference, so check the bounded set of candidates before writing too.
export async function legacyEmployeeExists(db: SupabaseClient, companyId: string, value: string, exceptId?: string) {
  const query = db.from('employees')
    .select('personnummer', {count: 'exact'})
    .eq('company_id', companyId)
    .eq('is_active', true)
    .is('identity_reference', null)
    .eq('personnummer_last4', extractLast4(value))
  if (exceptId) query.neq('id', exceptId)
  const {data, error, count} = await query
  if (error || !data || count !== data.length) throw new Error('Kunde inte kontrollera befintliga anställningar')
  return data.some(row => readEmployeeIdentity(row.personnummer) === value)
}

// Compare active rows in the same company's list before masking. Never merge
// historical contracts or send the matching key to the browser.
export function employeeListForReview<T extends {
  personnummer: string
  is_active: boolean
}>(employees: T[]) {
  const identities = employees.map(row => {
    try {
      return readEmployeeIdentity(row.personnummer)
    } catch {
      return null
    }
  })
  const counts = new Map<string, number>()
  identities.forEach((value, i) => {
    if (value && employees[i].is_active) counts.set(value, (counts.get(value) ?? 0) + 1)
  })
  return employees.map((row, i) => {
    const value = identities[i]
    return {
      ...row,
      personnummer: value ? maskPersonnummer(value) : '—',
      personnummer_last4: undefined,
      identity_reference: undefined,
      identity_review: !value ? 'invalid' : row.is_active && (counts.get(value) ?? 0) > 1 ? 'duplicate' : null,
    }
  })
}
