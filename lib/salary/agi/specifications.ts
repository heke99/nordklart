import { z } from 'zod'
import { readEmployeeIdentity } from '../employee-identity'

export const savedDeclaration = z.object({
  employee_count: z.number().int().positive(),
  individuppgifter: z.array(z.object({
    personnummer: z.string(),
    specificationNumber: z.number().int().min(1).max(999_999_999),
    removed: z.boolean().optional(),
  })),
}).refine(value => value.individuppgifter.length === value.employee_count)

// A replacement IU must retain the FK215/FK570 pair. Check both directions
// even on removal. An absent row is not an instruction to delete a filed IU.
export function specificationsMatch(
  previous: unknown,
  current: Array<Record<string, unknown>>,
  correction: boolean,
) {
  const prior = previous == null ? null : savedDeclaration.safeParse(previous)
  const next = savedDeclaration.safeParse({ employee_count: current.length, individuppgifter: current })
  if (!next.success || (prior && !prior.success)) return false
  const byNumber = new Map<number, string>()
  const byPerson = new Map<string, number>()
  const active = new Set<number>()
  try {
    for (const row of prior?.data.individuppgifter ?? []) {
      const identity = readEmployeeIdentity(row.personnummer)
      const number = row.specificationNumber
      if (byPerson.has(identity) || byNumber.has(number)) return false
      byPerson.set(identity, number)
      byNumber.set(number, identity)
      if (!row.removed) active.add(number)
    }
    const seenPeople = new Set<string>()
    const seenNumbers = new Set<number>()
    for (const row of next.data.individuppgifter) {
      const identity = readEmployeeIdentity(row.personnummer)
      const number = row.specificationNumber
      if (seenPeople.has(identity) || seenNumbers.has(number)) return false
      if (byPerson.has(identity) && byPerson.get(identity) !== number) return false
      if (byNumber.has(number) && byNumber.get(number) !== identity) return false
      if (row.removed && (!correction || !byNumber.has(number))) return false
      seenPeople.add(identity)
      seenNumbers.add(number)
      active.delete(number)
    }
    return !correction || active.size === 0
  } catch {
    return false
  }
}
