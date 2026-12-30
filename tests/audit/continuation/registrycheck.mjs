// The lab has no provider configured and the app runs behind the offline transport.
// Verify the ordinary service-unavailable path. Never call a registry provider.
import { suite, sql } from './suite.mjs'
if (
  process.env.AUDIT_FLOW_COPY !== 'pgflow10' ||
  process.env.AUDIT_OUTBOX !== 'simulated' ||
  !sql('show data_directory').endsWith('/pgflow10') ||
  Object.keys(process.env).some((k) => k.startsWith('BOLAGSVERKET_') && process.env[k])
)
  throw Error('Requires offline local lab')
const root = '/api/company-registry/bolagsverket/'
await suite(
  'registrycheck',
  async ({ check, compare }) => {
    const snapshot = () =>
      sql(
        "select count(*),sum(s.xmin::text::bigint) from company_settings s join companies c on c.id=s.company_id where c.name='Testbolag A'",
      )
    const before = snapshot()
    for (const trial of ['Första försök', 'Omtag']) {
      await check(
        trial + ' · frånkopplat register ger ej tillgängligt',
        root + 'health',
        'GET',
        undefined,
        (r) => [r.http, r.json?.available, r.json?.configured],
        [503, false, false],
      )
      await check(
        trial + ' · ingen påbörjad anslutning',
        root + 'diagnostics',
        'GET',
        undefined,
        (r) => [r.http, r.json?.configured, r.json?.token === null, r.json?.isAlive === null],
        [503, false, true, true],
      )
      await check(
        trial + ' · syntetisk årsredovisning kan inte hämtas',
        root + 'documents/lab-arsredovisning',
        'GET',
        undefined,
        (r) => [r.http, r.json?.available],
        [503, false],
      )
    }
    compare('Bolagets inställningar oförändrade', before === snapshot(), true)
  },
  'admin',
)
