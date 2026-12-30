// Disposable local lab only. No bookings, cron, messages, external calendars or company settings writes.
// Only the test cohort is cleaned up, including the rows soft-deleted through the product API.
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual as same } from 'node:util'
import { suite, sql, fixture, uuid } from './suite.mjs'

const company = uuid(fixture.company)
const owner = uuid(fixture.owner)
const scope = `company_id='${company}'`
const tag = 'AuditPlan' + randomUUID().replaceAll('-', '')
const cohort = (column) => `${scope} and ${column} like '${tag}%'`
const count = (table, where) => Number(sql(`select count(*) from ${table} where ${where}`))
const one = (table, where) => count(table, where) === 1
const read = (columns, table, where) =>
  JSON.parse(sql(`select row_to_json(t) from (select ${columns} from ${table} where ${where}) t`) || 'null')
const keysMatch = (row, desired) => !!row && Object.entries(desired).every(([key, v]) => same(row[key], v))
const code = (r) => r.http
const ok = (r) => [r.http, r.json?.success === true]
const done = (r) => [r.http, r.json?.data?.success === true]
const list = (r) => (Array.isArray(r?.json?.data) ? r.json.data : [])
const created = (r) => r?.json?.data
const deadlines = '/api/deadlines'
const calendar = '/api/calendar/feed'
const library = '/api/settings/booking-templates'
const counterparties = '/api/settings/counterparty-templates'
const date = new Date()
const today = date.toISOString().slice(0, 10)
function upcoming(month) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), month - 1, 15))
  if (d.toISOString().slice(0, 10) < today) d.setUTCFullYear(d.getUTCFullYear() + 1)
  return d.toISOString().slice(0, 10)
}
const winter = upcoming(1)
const summer = upcoming(7)
const localClock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Stockholm',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function eventTime(event, day, time) {
  const match = event.match(/^DTSTART(?:;TZID=([^:\r\n]+))?:(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(Z?)$/m)
  if (!match) return false
  const [, zone, y, m, d, h, minute, s, z] = match
  const iso = `${y}-${m}-${d}`
  if (!z) return (!zone || zone === 'Europe/Stockholm') && iso === day && h + ':' + minute === time
  const instant = new Date(`${iso}T${h}:${minute}:${s}Z`)
  return (
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(instant) === day &&
    localClock.format(instant) === time
  )
}
function parseCalendar(r) {
  const text =
    r?.bytes
      ?.toString('utf8')
      .replace(/\r?\n[ \t]/g, '')
      .replaceAll('\r', '') || ''
  const events = text.match(/BEGIN:VEVENT\n[\s\S]*?END:VEVENT/g) || []
  const eventFor = (id) => events.find((v) => v.includes('UID:deadline-' + id + '@')) || ''
  return {
    events,
    eventFor,
    valid: text.startsWith('BEGIN:VCALENDAR') && text.trimEnd().endsWith('END:VCALENDAR'),
  }
}

async function calendarChecks({ check, compare, blocked }, jan, jul, customer) {
  if (count('calendar_feeds', scope) !== 0) {
    blocked('Kalenderns livscykel', 'Befintlig kalender lämnas orörd')
    return
  }
  await check(
    'Kalender saknas före ny prenumeration',
    calendar,
    'GET',
    undefined,
    (r) => [r.http, r.json?.data === null],
    [200, true],
  )
  const res = await check(
    'Skapa lokal kalender med båda innehållsvalen',
    calendar,
    'POST',
    undefined,
    (r) => [r.http, created(r)?.is_active, created(r)?.include_tax_deadlines, created(r)?.include_invoices],
    [200, true, true, true],
  )
  if (!created(res)?.id) {
    blocked('Kontroll av kalenderinnehåll', 'Kunde inte skapa en egen testkalender')
    return
  }
  const feed = created(res)
  const own = `${scope} and user_id='${owner}' and id='${uuid(feed.id)}'`
  if (!one('calendar_feeds', own)) throw Error('Missing local calendar')
  const invoice = randomUUID()
  const draft = `${scope} and user_id='${owner}' and id='${invoice}' and status='draft' and invoice_number is null and notes='${tag}'`
  try {
    // One unnumbered draft for the calendar interval. No invoice issuance, booking, or payment.
    sql(`insert into invoices(id,user_id,company_id,customer_id,invoice_date,due_date,status,invoice_number,notes,subtotal,vat_amount,total,currency)
   values ('${invoice}','${owner}','${company}','${customer}',current_date,current_date+30,'draft',null,'${tag}',100,25,125,'SEK')`)
    compare('SQL visar ett onumrerat utkast inom kalenderintervallet', count('invoices', draft), 1)
    const path = calendar + '/' + uuid(feed.feed_token)
    const state = () =>
      read(
        'is_active,include_tax_deadlines,include_invoices,access_count,last_accessed_at is not null as used',
        'calendar_feeds',
        own,
      )
    compare(
      'SQL visar aktiv kalender utan hämtningar',
      keysMatch(state(), { is_active: true, access_count: 0, used: false }),
      true,
    )
    await check(
      'Läs om webcal- och HTTP-länkarna utan att följa dem',
      calendar,
      'GET',
      undefined,
      (r) => {
        const f = created(r)
        return [
          r.http,
          f?.webcalUrl?.startsWith('webcal://') && f.webcalUrl.endsWith(path),
          f?.httpsUrl?.endsWith(path),
        ]
      },
      [200, true, true],
    )
    await check('Befintlig kalender skapas inte på nytt', calendar, 'POST', undefined, code, 409)
    compare('SQL visar en enda kalender', count('calendar_feeds', scope), 1)
    const range = (months) => {
      const d = new Date(date)
      d.setUTCMonth(d.getUTCMonth() + months)
      return d.toISOString().slice(0, 10)
    }
    const span = `${scope} and due_date between '${range(-3)}' and '${range(12)}'`
    const invoiceCount = count('invoices', span)
    const deadlineCount = count('deadlines', span)
    const first = await check(
      'Öppna lokal ICS och jämför antal med SQL',
      path,
      'GET',
      undefined,
      (r) => {
        const { events, valid } = parseCalendar(r)
        return [
          r.http,
          r.type === 'text/calendar',
          valid,
          events.length,
          events.filter((e) => e.includes('UID:invoice-')).length,
        ]
      },
      [200, true, true, deadlineCount + invoiceCount, invoiceCount],
    )
    if (!invoiceCount)
      blocked(
        'Fakturahändelse i prenumerationen',
        'Inga fakturor inom kalenderintervallet i den lokala datan',
      )
    if (first?.http === 200) {
      const { eventFor, events } = parseCalendar(first)
      const draftEvent = events.find((e) => e.includes('UID:invoice-' + invoice + '@'))
      compare(
        'Utkastets fakturanummer i kalendern',
        /^SUMMARY:.*#null/im.test(draftEvent || '') ? 'null' : 'utan nullvärde',
        'utan nullvärde',
      )
      if (draftEvent)
        compare(
          'Utkastets belopp och preliminära status i ICS',
          [draftEvent.includes('125 SEK'), draftEvent.includes('STATUS:TENTATIVE')],
          [true, true],
        )
      const a = eventFor(jan),
        b = eventFor(jul)
      compare('Januari och juli har varsin kalenderhändelse', [!!a, !!b], [true, true])
      if (a && b) {
        compare('ICS behåller klockslag i Stockholm under vintertid', eventTime(a, winter, '09:15'), true)
        compare('ICS behåller klockslag i Stockholm under sommartid', eventTime(b, summer, '13:45'), true)
        compare(
          'ICS visar väntande respektive färdig post och åäö',
          [a.includes('STATUS:TENTATIVE'), b.includes('STATUS:CONFIRMED'), b.includes('Räksmörgås')],
          [true, true, true],
        )
      }
      compare(
        'SQL räknar hämtningen och sätter åtkomsttid',
        keysMatch(state(), { access_count: 1, used: true }),
        true,
      )
    }
    async function update(label, changes) {
      await check(label, calendar, 'PUT', changes, (r) => [r.http, keysMatch(created(r), changes)], [
        200,
        true,
      ])
      compare('SQL efter ' + label.toLowerCase(), keysMatch(state(), changes), true)
    }
    await update('Stäng av fakturor', { include_invoices: false })
    const onlyTax = await check(
      'Abonnera enbart på valet Skattedeadlines',
      path,
      'GET',
      undefined,
      (r) => {
        const { eventFor, events } = parseCalendar(r)
        return [
          r.http,
          !!eventFor(jan),
          !!eventFor(jul),
          events.filter((e) => e.includes('UID:invoice-')).length,
        ]
      },
      [200, true, false, 0],
    )
    if (onlyTax?.http === 200)
      compare('Skatteposten har samma UID efter ändrat urval', !!parseCalendar(onlyTax).eventFor(jan), true)
    await update('Stäng av skattedeadlines', { include_tax_deadlines: false })
    await check(
      'Tom prenumeration är en läsbar kalender utan händelser',
      path,
      'GET',
      undefined,
      (r) => {
        const { events, valid } = parseCalendar(r)
        return [r.http, valid, events.length]
      },
      [200, true, 0],
    )
    await update('Visa enbart fakturor', { include_invoices: true })
    await check(
      'Endast fakturor matchar SQL när skattedeadlines är avstängda',
      path,
      'GET',
      undefined,
      (r) => {
        const { events } = parseCalendar(r)
        return [r.http, events.length, events.filter((e) => e.includes('UID:deadline-')).length]
      },
      [200, invoiceCount, 0],
    )
    await update('Pausa prenumerationen', { is_active: false })
    await check(
      'Läs om den pausade kalendern',
      calendar,
      'GET',
      undefined,
      (r) => [r.http, created(r)?.is_active, created(r)?.include_tax_deadlines, created(r)?.include_invoices],
      [200, false, false, true],
    )
    await update('Aktivera igen med ursprungliga val', {
      is_active: true,
      include_tax_deadlines: true,
      include_invoices: true,
    })
    const rotated = await check(
      'Förnya kalenderlänken och nollställ räknaren',
      calendar,
      'DELETE',
      undefined,
      (r) => [
        r.http,
        created(r)?.id === feed.id,
        !!created(r)?.feed_token && created(r)?.feed_token !== feed.feed_token,
        created(r)?.access_count,
        created(r)?.last_accessed_at === null,
      ],
      [200, true, true, 0, true],
    )
    compare(
      'SQL bekräftar nollställd åtkomststatistik',
      keysMatch(state(), { access_count: 0, used: false }),
      true,
    )
    if (created(rotated)?.feed_token) {
      await check(
        'Hämta kalendern via den nya lokala länken',
        calendar + '/' + uuid(created(rotated).feed_token),
        'GET',
        undefined,
        (r) => [r.http, parseCalendar(r).events.length],
        [200, deadlineCount + invoiceCount],
      )
      compare('SQL räknar första hämtningen efter förnyelse', state()?.access_count, 1)
    }
  } finally {
    // DELETE is link regeneration, not deletion. Restore the initial absence using the exact test id.
    sql(`delete from calendar_feeds where ${own}; delete from invoices where ${draft};`)
    compare('Eget kalenderutkast borttaget i SQL', count('invoices', scope + ` and id='${invoice}'`), 0)
    compare('Egen kalender borttagen i SQL', count('calendar_feeds', own), 0)
  }
  await check(
    'Ingen kalender efter återställning',
    calendar,
    'GET',
    undefined,
    (r) => [r.http, r.json?.data === null],
    [200, true],
  )
}

async function deadlinesAndCalendar(s) {
  const { check, compare, blocked } = s
  const ownIds = new Set()
  const selected = cohort('title') + ` and user_id='${owner}'`
  const customer = uuid(sql(`select id from customers where ${scope} order by id limit 1`))
  const winterData = {
    title: tag + ' Moms',
    due_date: winter,
    due_time: '09:15',
    deadline_type: 'tax',
    priority: 'critical',
    tax_deadline_type: 'moms_monthly',
    tax_period: winter.slice(0, 7),
    source: 'user',
    linked_report_type: 'vat',
    linked_report_period: { year: Number(winter.slice(0, 4)), month: 1 },
  }
  const summerData = {
    title: tag + ' Leverans',
    due_date: summer,
    due_time: '13:45',
    deadline_type: 'delivery',
    priority: 'important',
    customer_id: customer,
    notes: 'Räksmörgås',
  }
  const metadata = (record) =>
    ['tax_deadline_type', 'tax_period', 'linked_report_type', 'linked_report_period'].map((k) =>
      record?.[k] === null ? 'null' : same(record?.[k], winterData[k]) ? 'sparad' : 'avviker',
    )
  const expectedMetadata = Array(4).fill('sparad')
  try {
    const empty = await check(
      'Deadline utan rubrik avvisas vid skapande',
      deadlines,
      'POST',
      { ...winterData, title: '' },
      code,
      400,
    )
    if (created(empty)?.id) ownIds.add(uuid(created(empty).id))
    for (const [name, invalid] of [
      ['Felaktig skottdag', { due_date: '2031-02-29' }],
      ['Klockslag med sextio minuter', { due_time: '09:60' }],
    ]) {
      const bad = await check(
        name + ' ger valideringsfel',
        deadlines,
        'POST',
        { ...winterData, ...invalid },
        code,
        400,
      )
      if (created(bad)?.id) ownIds.add(uuid(created(bad).id))
    }
    compare('SQL saknar inlagda poster för ej giltig dag och tid', count('deadlines', selected), 0)
    const w = await check(
      'Skapa momsdeadline med period och rapportkoppling',
      deadlines,
      'POST',
      winterData,
      (r) => [r.http, created(r)?.is_completed, created(r)?.status, created(r)?.priority],
      [200, false, 'upcoming', 'critical'],
    )
    const u = await check(
      'Skapa leverans med befintlig kund och anteckning',
      deadlines,
      'POST',
      summerData,
      (r) => [r.http, created(r)?.customer?.id === customer, created(r)?.due_time === '13:45:00'],
      [200, true, true],
    )
    for (const r of [w, u]) if (created(r)?.id) ownIds.add(uuid(created(r).id))
    if (!created(w)?.id || !created(u)?.id) {
      blocked('Fortsatt prövning av deadlines', 'Kräver två nyskapade poster')
      return
    }
    const jan = uuid(created(w).id),
      jul = uuid(created(u).id)
    const byId = (id) => `${scope} and id='${id}' and user_id='${owner}'`
    const a = deadlines + '/' + jan,
      b = deadlines + '/' + jul
    compare('SQL visar två egna deadlines', count('deadlines', selected), 2)
    await check(
      'Läs om skattetyp, skatteperiod, rapporttyp och rapportperiod',
      a,
      'GET',
      undefined,
      (r) => [r.http, ...metadata(created(r))],
      [200, ...expectedMetadata],
    )
    const tax = read(
      'tax_deadline_type,tax_period,linked_report_type,linked_report_period',
      'deadlines',
      byId(jan),
    )
    compare(
      'SQL bevarar skattetyp, skatteperiod, rapporttyp och rapportperiod',
      metadata(tax),
      expectedMetadata,
    )
    compare(
      'SQL visar rätt tid, prioritet och kund på leverans',
      one(
        'deadlines',
        byId(jul) +
          ` and due_date='${summer}' and due_time='13:45' and priority='important' and customer_id='${customer}'`,
      ),
      true,
    )
    const ordered = [winter, summer].sort()
    const matching = (r) => list(r).filter((row) => [jan, jul].includes(row.id))
    const statusFilter = async (label, query, ids) => {
      await check(
        label,
        deadlines + '?' + query,
        'GET',
        undefined,
        (r) => [r.http, matching(r).length, matching(r).every((row) => ids.includes(row.id))],
        [200, ids.length, true],
      )
    }
    await check(
      'Datumintervall omfattar båda gränser i tidsordning',
      deadlines + '?from=' + ordered[0] + '&to=' + ordered[1],
      'GET',
      undefined,
      (r) => [
        r.http,
        same(
          matching(r).map((x) => x.due_date),
          ordered,
        ),
      ],
      [200, true],
    )
    await statusFilter('Filtrera på typ och exakt dag', 'type=tax&from=' + winter + '&to=' + winter, [jan])
    await statusFilter('Båda deadlines är öppna', 'status=pending', [jan, jul])
    const edit = {
      deadline_type: 'report',
      due_date: upcoming(6),
      priority: 'normal',
      customer_id: null,
      notes: null,
      due_time: null,
    }
    await check(
      'Ändra datum och typ, töm tid, anteckning och kund',
      b,
      'PUT',
      edit,
      (r) => [r.http, keysMatch(created(r), edit), created(r)?.customer === null],
      [200, true, true],
    )
    await check(
      'Läs om ändringen med oförändrad rubrik',
      b,
      'GET',
      undefined,
      (r) => [r.http, keysMatch(created(r), edit), created(r)?.title === summerData.title],
      [200, true, true],
    )
    compare(
      'SQL verifierar rensade fält',
      one('deadlines', byId(jul) + ' and notes is null and due_time is null and customer_id is null'),
      true,
    )
    await statusFilter('Typfilter efter ändring', 'type=report', [jul])
    // Clear a title as in a form edit. Restore this test row unconditionally before later checks.
    await check('Tom rubrik avvisas även vid redigering', b, 'PUT', { title: '' }, code, 400)
    compare(
      'SQL visar inga ändrade leveranser med tom rubrik',
      count('deadlines', byId(jul) + " and title=''"),
      0,
    )
    await check(
      'Återställ leverans med tid och kund',
      b,
      'PUT',
      summerData,
      (r) => [
        r.http,
        keysMatch(created(r), { ...summerData, due_time: '13:45:00' }),
        created(r)?.customer?.id === customer,
      ],
      [200, true, true],
    )
    await check(
      'Markera leverans färdig från listan',
      b + '/complete',
      'POST',
      { is_completed: true },
      (r) => [r.http, created(r)?.is_completed, !!created(r)?.completed_at],
      [200, true, true],
    )
    await statusFilter('Filtret för avslutade visar endast leverans', 'status=completed', [jul])
    await statusFilter('Filtret för öppna visar endast skatt', 'status=pending', [jan])
    compare(
      'SQL visar slutförd leverans med tidsstämpel',
      one('deadlines', byId(jul) + ' and is_completed and completed_at is not null'),
      true,
    )
    await calendarChecks(s, jan, jul, customer)
    await check(
      'Ångra färdigmarkering från listan',
      b + '/complete',
      'POST',
      { is_completed: false },
      (r) => [r.http, created(r)?.is_completed, created(r)?.completed_at === null],
      [200, false, true],
    )
    compare(
      'SQL visar återöppnad leverans',
      one('deadlines', byId(jul) + ' and not is_completed and completed_at is null'),
      true,
    )

    // The list can uncheck a finished item while the original Undo action is still visible.
    await check(
      'Ångra efter manuell återöppning lämnar leveransen öppen',
      b + '/complete',
      'POST',
      { is_completed: false },
      (r) => [r.http, created(r)?.is_completed, created(r)?.completed_at === null],
      [200, false, true],
    )
    compare(
      'SQL visar öppet efter upprepad begäran om öppet läge',
      one('deadlines', byId(jul) + ' and not is_completed and completed_at is null'),
      true,
    )
    const transitions = {
      upcoming: ['action_needed', 'in_progress'],
      action_needed: ['in_progress', 'submitted'],
      in_progress: ['action_needed', 'submitted'],
      submitted: ['in_progress', 'confirmed'],
      confirmed: [],
    }
    const status = async (label, next) => {
      await check(
        label,
        a + '/status',
        'GET',
        undefined,
        (r) => [
          r.http,
          r.json?.currentStatus,
          r.json?.isCompleted,
          same(r.json?.validTransitions?.slice().sort(), transitions[next].slice().sort()),
        ],
        [200, next, next === 'confirmed', true],
      )
    }
    await status('Tillåtna steg för kommande deadline', 'upcoming')
    await check(
      'Direkt bekräftelse före inlämning avvisas',
      a + '/status',
      'PATCH',
      { status: 'confirmed' },
      code,
      400,
    )
    compare(
      'SQL visar oförändrad kommande post efter avslag',
      one('deadlines', byId(jan) + " and status='upcoming' and not is_completed"),
      true,
    )
    for (const [label, next] of [
      ['Begär åtgärd', 'action_needed'],
      ['Starta arbete', 'in_progress'],
      ['Markera inlämnad', 'submitted'],
      ['Återgå till arbete', 'in_progress'],
      ['Markera inlämnad på nytt', 'submitted'],
      ['Bekräfta anmälan lokalt', 'confirmed'],
    ]) {
      await check(label, a + '/status', 'PATCH', { status: next }, ok, [200, true])
      await status(label + ' – läs om status och möjliga steg', next)
      const closed = next === 'confirmed'
      compare(
        'SQL efter ' + label.toLowerCase(),
        one(
          'deadlines',
          byId(jan) +
            ` and status='${next}' and status_changed_at is not null and is_completed=${closed} and (completed_at is not null)=${closed}`,
        ),
        true,
      )
    }
    await statusFilter('Bekräftad skatt visas som slutförd', 'status=completed&type=tax', [jan])
    await check(
      'Bekräftad deadline är slutstatus i statusflödet',
      a + '/status',
      'PATCH',
      { status: 'in_progress' },
      code,
      400,
    )
    await check(
      'Återöppna via listan utan att lämna öppen post i slutstatus',
      a + '/complete',
      'POST',
      { is_completed: false },
      (r) =>
        [200, 400, 409].includes(r.http)
          ? created(r)?.is_completed === false && created(r)?.status === 'confirmed'
            ? 'confirmed och öppen'
            : 'samstämmig'
          : 'oväntat HTTP-svar',
      'samstämmig',
    )
    await check(
      'Öppen post har minst en möjlig statusövergång',
      a + '/status',
      'GET',
      undefined,
      (r) => [
        r.http,
        r.json?.isCompleted === true || r.json?.validTransitions?.length > 0
          ? 'samstämmig'
          : 'öppen utan övergångar',
      ],
      [200, 'samstämmig'],
    )
    compare(
      'SQL hittar inga öppna poster i bekräftad slutstatus',
      count('deadlines', byId(jan) + " and status='confirmed' and not is_completed and completed_at is null"),
      0,
    )
    for (const [label, path, id] of [
      ['skattepost', a, jan],
      ['leverans', b, jul],
    ]) {
      await check('Ta bort egen ' + label, path, 'DELETE', undefined, ok, [200, true])
      await check('Borttagen ' + label + ' kan inte läsas om', path, 'GET', undefined, code, 404)
      compare('SQL bekräftar borttagen ' + label, count('deadlines', byId(id)), 0)
    }
    await statusFilter('Egna poster borta ur listan', 'status=all', [])
  } finally {
    for (const id of ownIds) sql(`delete from deadlines where ${scope} and user_id='${owner}' and id='${id}'`)
    if (count('deadlines', selected)) sql(`delete from deadlines where ${selected}`)
    compare('Inga kvarvarande egna deadlines', count('deadlines', selected), 0)
  }
}

async function bookingTemplates({ check, compare, blocked }) {
  const table = 'booking_template_library'
  const own = cohort('name') + ` and created_by='${owner}' and not is_system`
  const sqlCount = () => count(table, own + ' and is_active')
  const usage = `${scope} and template_id in (select id from ${table} where ${own})`
  const selectOwn = (r) => list(r).filter((row) => row.name.startsWith(tag))
  const basic = {
    name: tag + ' Kontor',
    description: 'Enkel mall',
    category: 'other',
    entity_type: 'all',
    lines: [
      { account: '6110', label: 'Kontorsmaterial', side: 'debit', type: 'business', ratio: 1 },
      { account: '1930', label: 'Bank', side: 'credit', type: 'settlement', ratio: 1 },
    ],
  }
  const other = {
    ...basic,
    name: tag + ' Porto',
    lines: [{ ...basic.lines[0], account: '6250', label: 'Porto' }, basic.lines[1]],
  }
  const vat = {
    ...basic,
    name: tag + ' Moms',
    category: 'vat',
    description: 'Tre rader med åäö',
    entity_type: 'aktiebolag',
    lines: [
      { ...basic.lines[0], ratio: 0.8 },
      { account: '2641', label: 'Ingående moms', side: 'debit', type: 'vat', vat_rate: 0.25 },
      basic.lines[1],
    ],
  }
  const checkData = (payload) => (r) => [
    r.http,
    keysMatch(created(r), payload),
    created(r)?.is_system,
    created(r)?.is_active,
  ]
  const checkList = (name, wanted) =>
    check(
      name,
      library,
      'GET',
      undefined,
      (r) => {
        const found = selectOwn(r)
        return [r.http, found.length, wanted.every((spec) => found.some((row) => keysMatch(row, spec)))]
      },
      [200, wanted.length, true],
    )
  const del = async (label, id) => {
    await check('Inaktivera ' + label, library, 'DELETE', { id }, done, [200, true])
    compare('SQL visar dold ' + label, one(table, own + ` and id='${id}' and not is_active`), true)
  }
  const touch = async (label, id) => {
    await check('Registrera användning av ' + label, library + '/' + id + '/touch', 'POST', undefined, done, [
      200,
      true,
    ])
    compare(
      'SQL visar en användningsrad för ' + label,
      count('booking_template_usage', usage + ` and template_id='${id}' and last_used_at is not null`),
      1,
    )
  }
  try {
    const systems = count(table, 'is_system and is_active')
    await check(
      'Mallbibliotekets systemmallar matchar SQL',
      library,
      'GET',
      undefined,
      (r) => [r.http, list(r).filter((x) => x.is_system).length, selectOwn(r).length],
      [200, systems, 0],
    )
    await check(
      'Mall med för få rader avvisas',
      library,
      'POST',
      { ...basic, lines: basic.lines.slice(0, 1) },
      code,
      400,
    )
    compare('SQL visar ingen delvis skapad mall', sqlCount(), 0)
    const first = await check('Skapa par med debet och kredit', library, 'POST', basic, checkData(basic), [
      201,
      true,
      false,
      true,
    ])
    const second = await check('Skapa en andra företagsmall', library, 'POST', other, checkData(other), [
      201,
      true,
      false,
      true,
    ])
    if (!created(first)?.id || !created(second)?.id) {
      blocked('Ändra och exportera egna mallar', 'Två skapade mallar behövs')
      return
    }
    const x = uuid(created(first).id),
      y = uuid(created(second).id)
    compare('SQL visar två aktiva företagsmallar', sqlCount(), 2)
    await checkList('Läs om båda mallarnas rader', [basic, other])
    await check('Lägg till momsrad och byt företagsform', library + '/' + x, 'PUT', vat, checkData(vat), [
      200,
      true,
      false,
      true,
    ])
    await check(
      'Avvisa fel kontolängd vid redigering',
      library + '/' + x,
      'PUT',
      { lines: [{ ...basic.lines[0], account: '611' }, basic.lines[1]] },
      code,
      400,
    )
    const stored = read('name,description,category,entity_type,lines', table, own + ` and id='${x}'`)
    compare('SQL bevarar namn, moms, kvoter och konton efter avslag', same(stored, vat), true)
    await checkList('Ändrad mall behåller momsspecifikation och tecken', [vat, other])
    await touch('momsmall', x)
    await touch('portomall', y)
    async function verifyOrder(label, ids) {
      const fromSql = sql(
        `select template_id from booking_template_usage where ${usage} order by last_used_at desc`,
      ).split('\n')
      compare('SQL sorterar efter senaste val av ' + label, same(fromSql, ids), true)
      await check(
        'Listordning efter senaste val av ' + label,
        library,
        'GET',
        undefined,
        (r) => {
          const actual = selectOwn(r).map((t) => t.id)
          return [
            r.http,
            same(actual, fromSql)
              ? 'nyast först'
              : same(actual, fromSql.slice().reverse())
                ? 'äldst först'
                : 'annan ordning',
            selectOwn(r).every((t) => !!t.last_used_at),
          ]
        },
        [200, 'nyast först', true],
      )
    }
    await verifyOrder('portomall', [y, x])
    await touch('momsmall på nytt', x)
    await verifyOrder('momsmall', [x, y])
    compare('SQL visar två användningsrader efter tre val', count('booking_template_usage', usage), 2)
    const exportCount = count(table, scope + ' and is_active and not is_system')
    const exp = await check(
      'Exportera aktiva företagsmallar utan systemmallar',
      library + '/export',
      'GET',
      undefined,
      (r) => [r.http, r.json?.version, r.json?.templates?.length],
      [200, 1, exportCount],
    )
    const subset = exp?.json?.templates?.filter((row) => row.name.startsWith(tag)) || []
    const intact = subset.length === 2 && [vat, other].every((spec) => subset.some((row) => same(row, spec)))
    compare('Exporterade rader motsvarar inmatningen utan interna fält', intact, true)
    await del('momsmall', x)
    await checkList('Borttagen momsmall filtreras ur listan', [other])
    await del('portomall', y)
    await checkList('Inga egna mallar kvar i listan', [])
    await check(
      'Inaktiva mallar saknas i exporten',
      library + '/export',
      'GET',
      undefined,
      (r) => [r.http, r.json?.templates?.filter((t) => t.name.startsWith(tag)).length],
      [200, 0],
    )
    await check(
      'Ogiltig sista mall stoppar hela filimporten',
      library + '/import',
      'POST',
      { version: 1, templates: [vat, { ...other, lines: [] }] },
      code,
      400,
    )
    compare('SQL visar inga aktiva poster efter avvisad fil', sqlCount(), 0)
    if (!intact) {
      blocked('Återimport av egna exportdata', 'Exporten saknar jämförbara rader')
      return
    }
    const imported = await check(
      'Återimportera endast de två egna mallarna',
      library + '/import',
      'POST',
      { version: exp.json.version, templates: subset },
      (r) => [r.http, r.json?.imported, selectOwn(r).length],
      [201, 2, 2],
    )
    compare('SQL visar två nyimporterade aktiva mallar', sqlCount(), 2)
    await checkList('Läs om importerade mallar och samtliga konteringsrader', [vat, other])
    const rows = selectOwn(imported)
    compare(
      'Importen återanvänder inga gamla mallposter',
      rows.length === 2 && rows.every((row) => ![x, y].includes(row.id)),
      true,
    )
    for (const [index, row] of rows.entries()) await del('importerad mall ' + (index + 1), uuid(row.id))
    compare('SQL visar inga aktiva egna mallar efter borttagning', sqlCount(), 0)
  } finally {
    sql(
      `begin; delete from booking_template_usage where ${usage}; delete from ${table} where ${own}; commit;`,
    )
    compare('Egna mallar och inaktiva kopior bortstädade', count(table, own), 0)
  }
}

async function counterpartyTemplates({ check, compare }) {
  const table = 'categorization_templates'
  const own = cohort('counterparty_name') + ` and user_id='${owner}'`
  // The product learns these through transactions. Isolate the list and removal paths without posting anything.
  try {
    sql(`insert into categorization_templates(user_id,company_id,counterparty_name,debit_account,credit_account,occurrence_count,source) values
   ('${owner}','${company}','${tag}A','6110','1930',2,'user_approved'),
   ('${owner}','${company}','${tag}B','6250','1930',7,'user_approved');`)
    const ownRows = (r) => list(r).filter((row) => row.counterparty_name.startsWith(tag))
    await check(
      'Motpartsmallar visas i fallande frekvens',
      counterparties,
      'GET',
      undefined,
      (r) => [r.http, ownRows(r).map((row) => row.occurrence_count)],
      [200, [7, 2]],
    )
    for (const [suffix, frequency, remaining] of [
      ['B', 7, [2]],
      ['A', 2, []],
    ]) {
      const id = uuid(sql(`select id from ${table} where ${own} and counterparty_name='${tag}${suffix}'`))
      await check('Ta bort motpartsmall med frekvens ' + frequency, counterparties, 'DELETE', { id }, done, [
        200,
        true,
      ])
      compare(
        'SQL visar inaktiverad motpartsmall ' + frequency,
        one(table, own + ` and id='${id}' and not is_active`),
        true,
      )
      await check(
        'Kvar i motpartslistan efter borttagning av mall ' + frequency,
        counterparties,
        'GET',
        undefined,
        (r) => [r.http, ownRows(r).map((row) => row.occurrence_count)],
        [200, remaining],
      )
    }
  } finally {
    sql(`delete from ${table} where ${own}`)
    compare('Båda testmotparterna bortstädade i SQL', count(table, own), 0)
  }
}

async function companySettings({ check, compare }) {
  const select = () =>
    read(
      'coalesce(s.entity_type,c.entity_type) as entity_type,s.fiscal_year_start_month,s.vat_registered,s.vat_deduction_percent,s.accounting_method,s.invoice_default_days,s.onboarding_complete,s.updated_at',
      'company_settings s join companies c on c.id=s.company_id',
      `s.company_id='${company}'`,
    )
  const initial = select()
  const values = { ...initial }
  delete values.updated_at
  const readSettings = (r) => [
    r.http,
    created(r)?.company_id === company,
    !!initial && keysMatch(created(r), values),
  ]
  await check(
    'Företagsform, moms, räkenskapsår och betalningsvillkor matchar SQL',
    '/api/settings',
    'GET',
    undefined,
    readSettings,
    [200, true, true],
  )
  // Both negative cases are rejected before writes by the form schema and by the logo handler.
  await check(
    'Avdragsrätt över hundra procent avvisas utan sparning',
    '/api/settings',
    'PUT',
    { vat_deduction_percent: 101 },
    code,
    400,
  )
  await check(
    'Ingen fil vald vid logotypuppladdning',
    '/api/settings/logo',
    'POST',
    new FormData(),
    code,
    400,
  )
  compare('SQL visar oförändrad inställningsrad inklusive ändringstid', same(select(), initial), true)
  await check('Läs om oförändrade inställningar', '/api/settings', 'GET', undefined, readSettings, [
    200,
    true,
    true,
  ])
}

await suite('planning', async (s) => {
  await companySettings(s)
  await deadlinesAndCalendar(s)
  await bookingTemplates(s)
  await counterpartyTemplates(s)
})
