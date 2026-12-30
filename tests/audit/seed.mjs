// One-use fixture for the isolated Auth + PostgREST cluster. Refuse any other target.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { save } from './inventory.mjs'
const {
  PGHOST,
  PGPORT,
  PGDATABASE,
  PGUSER,
  NKPW,
  SUPABASE_SERVICE_ROLE_KEY: key,
  NEXT_PUBLIC_SUPABASE_URL: url,
} = process.env
if (
  PGHOST !== '127.0.0.1' ||
  PGPORT !== '58433' ||
  PGDATABASE !== 'postgres' ||
  PGUSER !== 'postgres' ||
  url !== 'http://127.0.0.1:58431' ||
  !key ||
  !NKPW
)
  throw Error('Expected the disposable local audit stack')
function sql(input) {
  return execFileSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-Atq'], { input, encoding: 'utf8' }).trim()
}
if (sql('select count(*) from companies') !== '0') throw Error('Expected an empty company register')
const users = {}
for (const role of ['owner', 'viewer', 'admin', 'new']) {
  const email = role + '@audit.example.org'
  const response = await fetch(url + '/auth/v1/admin/users', {
    method: 'POST',
    redirect: 'error',
    headers: { authorization: 'Bearer ' + key, apikey: key, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: NKPW, email_confirm: true }),
  })
  if (!response.ok) throw Error('Local Auth: ' + response.status)
  const { id } = await response.json()
  if (!/^[\da-f-]{36}$/i.test(id)) throw Error('Invalid local fixture')
  users[role] = id
}
const { owner, viewer, admin } = users
const company = randomUUID(),
  period = randomUUID(),
  other = randomUUID()
sql(`BEGIN;
INSERT INTO public.companies(id,name,entity_type,org_number,created_by) VALUES
('${company}','Testbolag A','aktiebolag','5560000001','${owner}'),
('${other}','Testbolag B','enskild_firma','5560000002','${owner}');
INSERT INTO company_members(company_id,user_id,role) VALUES
('${company}','${owner}','owner'),('${other}','${owner}','owner'),('${company}','${viewer}','viewer');
INSERT INTO company_settings(company_id,company_name,accounting_method) VALUES
('${company}','Testbolag A','accrual'),('${other}','Testbolag B','cash') ON CONFLICT(company_id) DO NOTHING;
INSERT INTO user_preferences(user_id,active_company_id) VALUES ('${owner}','${company}'),('${viewer}','${company}')
ON CONFLICT(user_id) DO UPDATE SET active_company_id=excluded.active_company_id;
INSERT INTO fiscal_periods(id,company_id,user_id,name,period_start,period_end) VALUES
('${period}','${company}','${owner}','2026','2026-01-01','2026-12-31');
INSERT INTO platform_roles(user_id,role) VALUES('${admin}','platform_admin');
SELECT set_config('request.jwt.claims','{"sub":"${admin}","role":"authenticated"}',true);
SELECT set_config('request.jwt.claim.sub','${admin}',true);
SELECT set_config('request.jwt.claim.role','authenticated',true);
SELECT platform_grant_complimentary_full_access('${company}');
SELECT platform_grant_complimentary_full_access('${other}');
COMMIT;`)
save('fixture.json', { company, period, other, owner })
sql(`BEGIN;
INSERT INTO chart_of_accounts(user_id,company_id,account_number,account_name,account_class,account_type,normal_balance)
VALUES ('${owner}','${company}','1930','Bank',1,'asset','debit'),
('${owner}','${company}','3001','Försäljning',3,'revenue','credit'),
('${owner}','${company}','2611','Utgående moms',2,'liability','credit')
ON CONFLICT(company_id,account_number) DO NOTHING;
INSERT INTO customers(user_id,company_id,name,customer_type) SELECT '${owner}','${company}','Kund '||lpad(i::text,4,'0'),'swedish_business' FROM generate_series(1,1201) i;
INSERT INTO suppliers(user_id,company_id,name,supplier_type) SELECT '${owner}','${company}','Leverantör '||lpad(i::text,4,'0'),'swedish_business' FROM generate_series(1,1201) i;
INSERT INTO articles(user_id,company_id,name,price_excl_vat,article_number) SELECT '${owner}','${company}','Artikel '||lpad(i::text,4,'0'),20,'A'||i FROM generate_series(1,1201) i;
COMMIT;`)
