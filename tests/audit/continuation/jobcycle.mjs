// Use the fresh synthetic scheduler copy after outbox and reminderlab.
import { makeK2 } from './k2lab.mjs'
import { suite, sql, uuid } from './suite.mjs'
import { jobs } from './joblab.mjs'
import { randomUUID } from 'node:crypto'
const { actor, owner, company, where } = await makeK2('labround', '556086')
const n = (q) => Number(sql(q))
const count = (table, test = 'true') =>
  n('select count(*) from ' + table + ' where ' + where + ' and ' + test)
const days = [-10, 2, 70, -20]
const dates = days.map(() => randomUUID())
const status = () =>
  dates.map((id) => sql('select status from deadlines where ' + where + " and id='" + id + "'"))
sql(`begin;
update company_settings set pays_salaries=true,f_skatt=true where ${where};
insert into deadlines(id,user_id,company_id,title,due_date,deadline_type,status,is_completed) values ${dates.map((id, i) => "('" + id + "','" + owner + "','" + company + "','Lab datum',current_date+(" + days[i] + "),'other','" + (i === 3 ? 'confirmed' : 'upcoming') + "'," + (i === 3) + ')').join(',')};
commit;`)
const total = () =>
  sql(
    "select count(*),sum(debit_amount),sum(credit_amount) from journal_entries e join journal_entry_lines l on e.id=l.journal_entry_id where e.status in ('posted','reversed')",
  )
    .split('|')
    .map(Number)
await suite(
  'jobcycle',
  async ({ check, compare, blocked }) => {
    const job = jobs(check)
    compare('Fyra systemlägen före körning', status(), ['upcoming', 'upcoming', 'upcoming', 'confirmed'])
    for (const i of [1, 2]) {
      await job(
        'Daglig status för datum ' + i,
        'deadlines/status',
        'GET',
        (r) => [
          r.http,
          r.json?.success,
          Number.isInteger(r.json?.updated),
          i === 1 ? r.json?.updated >= 2 : r.json?.updated === 0,
        ],
        [200, true, true, true],
      )
      compare('Överskriden, nära, långt kvar och redan klar ' + i, status(), [
        'overdue',
        'action_needed',
        'upcoming',
        'confirmed',
      ])
    }
    const agi = () =>
      count(
        'deadlines',
        "source='system' and tax_deadline_type='arbetsgivardeklaration' and due_date >= date_trunc('year',current_date)+interval '1 year'",
      )
    for (const i of [1, 2]) {
      await job(
        'Skapa nästa års frister för alla testbolag ' + i,
        'tax-deadlines',
        'GET',
        (r) => [
          r.http,
          r.json?.success,
          r.json?.usersProcessed > 0,
          i === 1 ? r.json?.totalCreated > 0 : r.json?.totalCreated === 0,
        ],
        [200, true, true, true],
      )
      compare('SQL nästa års AGI-frister finns i provbolaget ' + i, agi() > 0, true)
    }
    const source = sql(
      "select i.id,i.company_id,i.user_id,i.journal_entry_id,a.id from invoices i join customers c on i.customer_id=c.id join invoice_items a on a.invoice_id=i.id where c.email like 'laboutbox%xaccrual@audit.example.org' and a.accrual_balance_account='2970' and i.status='sent' and i.journal_entry_id is not null and not exists(select 1 from accrual_schedules s where s.invoice_id=i.id) order by i.created_at desc limit 1",
    )
    if (source) {
      const [id, co, user, je, line] = source.split('|').map(uuid)
      const sid = randomUUID()
      sql(`begin;
 insert into accrual_schedules(id,user_id,company_id,direction,invoice_id,invoice_item_id,balance_account,target_account,total_amount,period_start,period_end,months,origin_journal_entry_id,posting_floor_date,status,description)
 select '${sid}','${user}','${co}','revenue','${id}','${line}','2970','3001',100,accrual_period_start,accrual_period_end,3,'${je}',current_date,'active','Lab tid' from invoice_items where id='${line}';
 insert into accrual_schedule_installments(user_id,company_id,schedule_id,period_month,amount,status)
 select '${user}','${co}','${sid}',date_trunc('month',current_date)+i*interval '1 month',case when i=2 then 33.34 else 33.33 end,'pending' from generate_series(0,2) i;
 commit;`)
      const stats = () =>
        sql(
          "select count(*) filter(where status='pending'),count(*) filter(where status='posted'),count(journal_entry_id),coalesce(sum(amount) filter(where status='posted'),0) from accrual_schedule_installments where schedule_id='" +
            sid +
            "'",
        )
          .split('|')
          .map(Number)
      compare('SQL tillagt provschema för verkligt bokförd periodiserad intäkt', stats(), [3, 0, 0, 0])
      for (const method of ['GET', 'POST']) {
        await job(
          'Bokför aktuell månad ' + method,
          'bookkeeping/accruals/post-due',
          method,
          (r) => [r.http, r.json?.success, r.json?.failed],
          [200, true, 0],
        )
        compare('SQL exakt en bokad månad ' + method, stats(), [2, 1, 1, 33.33])
        compare(
          'SQL 2970 och 3001 för just denna faktura ' + method,
          sql(
            "select sum(debit_amount-credit_amount) filter(where account_number='2970'),sum(debit_amount-credit_amount) filter(where account_number='3001') from journal_entry_lines where journal_entry_id='" +
              je +
              "' or journal_entry_id in(select journal_entry_id from accrual_schedule_installments where schedule_id='" +
              sid +
              "')",
          )
            .split('|')
            .map(Number),
          [-66.67, -33.33],
        )
      }
    } else blocked('Periodiseringens tidsstyrning', 'Kräver separat periodiserad kundfaktura från OUTBOX')
    const start = total()
    for (const method of ['GET', 'POST'])
      await job(
        'Bokslutsjobb ' + method,
        'bookkeeping/year-end/process',
        method,
        (r) => [r.http, r.json?.success, r.json?.outbox?.failed],
        [200, true, 0],
      )
    await job(
      'Aktivering av redan publicerade priser',
      'commerce/activate-scheduled-prices',
      'GET',
      (r) => [r.http, r.json?.success, Number.isInteger(r.json?.activated)],
      [200, true, true],
    )
    const docs = n('select count(*) from document_attachments where is_current_version')
    const verification = await job(
      'Lokala dokument, även metadata utan fil efter kopiering',
      'documents/verify',
      'GET',
      (r) => [
        r.http,
        r.json?.processed,
        r.json?.verified > 0,
        r.json?.failures,
        r.json?.errors + r.json?.verified,
      ],
      [200, docs, true, 0, docs],
    )
    if (verification?.json?.errors)
      blocked(
        'Läsa samtliga kopierade dokument',
        String(verification.json.errors) + ' av ' + docs + ' utan fil i lokal minneslagring',
      )
    const empty = ['bank_connections', 'push_subscriptions', 'webhook_endpoints', 'webhooks'].map((t) =>
      n('select count(*) from ' + t),
    )
    compare('SQL tomma köer för anslutningar och mottagare', empty, [0, 0, 0, 0])
    for (const path of [
      'cloud-backup/auto-sync',
      'enable-banking/sync',
      'skatteverket/agi/kvittenser',
      'skatteverket/skattekonto/sync',
    ]) {
      await job(
        'Ingen extern koppling för ' + path,
        'extensions/' + path,
        'GET',
        (r) => [r.http, r.json?.processed ?? null, r.json?.errors ?? 0],
        [200, 0, 0],
      )
    }
    if (!empty.some(Boolean)) {
      await job('Aviseringsjobb utan prenumeranter', 'extensions/push-notifications')
      await job(
        'Tom leveranskö',
        'webhooks/dispatch',
        'GET',
        (r) => [r.http, r.json?.data?.picked, r.json?.data?.delivered, r.json?.data?.failed],
        [200, 0, 0, 0],
      )
    } else blocked('Avisering och händelseleverans', 'Kräver tomma mottagartabeller')
    for (const [stem, k] of [
      ['events', 'deleted'],
      ['idempotency', 'deleted'],
      ['sandbox', 'cleaned'],
    ]) {
      for (const i of [1, 2]) {
        await job(
          'Underhåll av syntetisk kopia ' + stem + ' ' + i,
          stem + '/cleanup',
          'GET',
          (r) => [r.http, r.json?.success, Number.isInteger(r.json?.[k]), i === 1 || r.json?.[k] === 0],
          [200, true, true, true],
        )
      }
    }
    compare('Oförändrade bokförda rader, debet och kredit efter övriga jobb', total(), start)
  },
  actor,
)
