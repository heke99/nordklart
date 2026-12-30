import { read } from '../inventory.mjs'
import { fixture, sql } from './suite.mjs'
const companyFilter = "company_id='" + fixture.company + "'"
const scalar = (q) => Number(sql(q))
// Reuse the synthetic birth date in the payroll unit tests with an unused test suffix.
// Every rerun creates its own employee because DELETE deactivates the record.
export function testIdentity() {
  const birth = read('lib/salary/__tests__/personnummer.test.ts').match(
    /validatePersonnummer\('(\d{8})\d{4}'\)/,
  )?.[1]
  if (!birth) throw Error('Missing local payroll fixture')
  for (let i = 981; i <= 999; i++) {
    const stem = birth + i
    const sum = [...stem.slice(2)].reduce((a, c, j) => {
      const n = Number(c) * (j % 2 ? 1 : 2)
      return a + (n > 9 ? n - 9 : n)
    }, 0)
    const id = stem + ((10 - (sum % 10)) % 10)
    if (
      scalar(
        `select count(*) from employees where ${companyFilter} and personnummer_last4='${id.slice(-4)}'`,
      ) === 0
    )
      return id
  }
  throw Error('Fresh payroll fixtures required')
}
