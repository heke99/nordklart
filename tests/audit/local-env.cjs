const crypto = require('node:crypto')
const rand = () => crypto.randomBytes(24).toString('hex')
const secret = rand(),
  key = (role) => {
    const enc = (x) => Buffer.from(JSON.stringify(x)).toString('base64url')
    const payload =
      enc({ alg: 'HS256', typ: 'JWT' }) +
      '.' +
      enc({ role, iss: 'supabase', exp: Math.floor(Date.now() / 1000) + 86400 })
    return payload + '.' + crypto.createHmac('sha256', secret).update(payload).digest('base64url')
  }
for (const [k, v] of Object.entries({
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:58431',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: key('anon'),
  SUPABASE_SERVICE_ROLE_KEY: key('service_role'),
  NEXT_PUBLIC_APP_URL: 'http://127.0.0.1:3420',
  NEXT_PUBLIC_REQUIRE_MFA: 'false',
  APP_URL: 'http://127.0.0.1:3420',
  LOCAL_SECRET: secret,
  PGPASS: rand(),
  NKPW: rand(),
  NEXT_TELEMETRY_DISABLED: 1,
  CRON_SECRET: rand(),
  PERSONNUMMER_ENCRYPTION_KEY: rand(),
}))
  console.log('export ' + k + '=' + v)
