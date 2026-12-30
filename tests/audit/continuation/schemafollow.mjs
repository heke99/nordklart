// Recheck the static list and six additional indirect writes, using schema metadata only.
// Existing fields are review candidates, never a migration or automatic rename map.
import { readFileSync, writeFileSync } from 'node:fs'
import { folder, sql } from './suite.mjs'
if (process.env.AUDIT_FLOW_COPY !== 'pgflow10' || !sql('show data_directory').endsWith('/pgflow10'))
  throw Error('Requires disposable local copy')
const paths = new URL('../../../docs/audits/system/underlag/schemaavvikelser.tsv', import.meta.url)
const rows = readFileSync(paths, 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((l) => l.split('\t'))
for (const [column, line] of Object.entries({
  bank_name: 34,
  clearing_number: 35,
  account_number: 36,
  invoice_default_notes: 42,
}))
  rows.push([
    'company_settings',
    column,
    'formulär',
    'components/settings/sections/InvoicingSettingsContent.tsx',
    String(line),
  ])
rows.push(['invoices', 'ore_rounding', 'byggare', 'lib/invoices/build-invoice-write.ts', '363'])
rows.push([
  'company_settings',
  'preliminary_tax_monthly',
  'skatteformulär',
  'components/settings/sections/TaxSettingsContent.tsx',
  '87',
])
const review = [
  [
    'company_settings',
    'invoice_default_notes clearing_number account_number bank_name default_our_reference',
    'Fakturering',
    'invoice_default_days bankgiro',
    'F05, F199–200',
    'Kontrollera lagringsplats för bank, betalningsvillkor, text och referens. Läs om före PDF.',
  ],
  [
    'company_settings',
    'employee_count has_employees',
    'Introduktion',
    'pays_salaries',
    'F05',
    'Skilj antal aktiva anställda från lönefunktion. Följ urvalet i guiden efter omstart.',
  ],
  [
    'company_settings',
    'contact_email status',
    'Skattekonto',
    'email tax_contact_email',
    'F05',
    'Bekräfta mottagarens roll och bolagets status innan en påminnelse förbereds.',
  ],
  [
    'company_settings',
    'preliminary_tax_monthly',
    'Skatt',
    'tax_contact_email',
    'F169',
    'Spara endast ändrad uppgift och kontrollera att tidigare skattebelopp bevaras.',
  ],
  [
    'company_settings',
    'address aktiekapital antal_aktier kvotvarde',
    'Årsredovisning',
    'address_line1 address_line2',
    'F05',
    'Stäm av rätt årsversion av kapital, antal, kvotvärde och fullständig adress i exporten.',
  ],
  [
    'customers',
    'vat_number_validated',
    'Kund och moms',
    'vat_number_validated_at',
    'F01, F05',
    'Skilj senaste valideringstid från själva valideringsresultatet. Kontrollera nästa faktura.',
  ],
  [
    'customers',
    'address_line2 default_payment_terms',
    'Kundregister',
    'address_line1',
    'F01, F42',
    'Skapa, ändra och importera med adressrad två och egen betalningsfrist. Läs om i v1 och webb.',
  ],
  [
    'webhook_deliveries',
    'last_error',
    'Leveranshistorik',
    'error',
    'F05',
    'Jämför ett misslyckat försök i testmottagare med felvisningen.',
  ],
  [
    'webhooks',
    'user_id',
    'Leveranshistorik',
    'company_id',
    'F05',
    'Kontrollera vilken aktör som ska registreras när ett försök loggas.',
  ],
  [
    'bank_file_imports',
    'imported_at',
    'Bankimport',
    'created_at updated_at',
    'F05',
    'Skilj skapande från slutförd import. Jämför tid och ordning efter omtag.',
  ],
  [
    'voucher_gap_explanations',
    'gap_number created_by',
    'Verifikationsluckor',
    'gap_start gap_end user_id',
    'F05, F98',
    'Prova ett nummer, ett intervall och ett redan upptaget nummer. Kontrollera vem som sparade.',
  ],
  [
    'fiscal_periods',
    'start_date end_date',
    'Fakturautskick',
    'period_start period_end',
    'F05',
    'Kontrollera år och gränsdatum vid förhandsvisning i ett brutet räkenskapsår.',
  ],
  [
    'fiscal_periods',
    'status locked_through',
    'Bokföringsperiod',
    'is_closed locked_at ledger_locked',
    'F05',
    'Kontrollera öppet, låst och avslutat år samt bolagets separata låsdatum.',
  ],
  [
    'invoices',
    'sent_at',
    'Fakturaaktiviteter',
    'status',
    'F05',
    'Jämför verklig händelsetid med markerad status vid skapande och omtag.',
  ],
  [
    'invoices',
    'total_amount',
    'Fakturaaktiviteter',
    'total total_sek',
    'F05',
    'Kontrollera både fakturavaluta och kronor vid delbetalning.',
  ],
  [
    'invoices',
    'ore_rounding',
    'Fakturautkast',
    '',
    'F02, F64',
    'Avgör om fakturan fryser avrundningsvalet. Spara, ändra standard och öppna igen.',
  ],
  [
    'notification_settings',
    'company_id missing_underlag_enabled',
    'Aviseringar',
    'user_id',
    'F05',
    'Fastställ om valet gäller användare eller bolag. Prova två bolag och kontrollera kvarstående val.',
  ],
  [
    'journal_entry_lines',
    'description',
    'Verifikationsutkast',
    'line_description',
    'F05',
    'Stäm av radtext och rubrik var för sig vid förslag, redigering och sparande.',
  ],
  [
    'supplier_invoices',
    'total_amount',
    'Leverantörsbetalning',
    'total total_sek remaining_amount',
    'F05',
    'Jämför fakturabelopp, rest och bokförda belopp vid betalning och ångring.',
  ],
  [
    'deadlines',
    'completed_by type period',
    'Arbetsgivardeklaration',
    'is_completed tax_deadline_type tax_period',
    'F05, F103',
    'Håll isär genererad fil, faktiskt inskick och kvittens. Kontrollera rätt period och status efter varje steg.',
  ],
]
const data = JSON.parse(
  sql(
    "select json_agg(json_build_array(table_name,column_name)) from information_schema.columns where table_schema='public'",
  ),
)
const known = new Set(data.map((r) => r.join('.')))
const keys = new Set(rows.map((r) => r[0] + '.' + r[1]))
const result = []
for (const [table, cols, area, candidates, check, test] of review) {
  const current = candidates ? candidates.split(' ') : []
  if (current.some((c) => !known.has(table + '.' + c))) throw Error('Check reference fields for ' + table)
  for (const col of cols.split(' ')) {
    if (!keys.delete(table + '.' + col)) throw Error('Unexpected review field')
    const matching = rows.filter((r) => r[0] === table && r[1] === col)
    const refs = [...new Set(matching.map((r) => r[3] + ':' + r[4]))]
    result.push([
      area,
      table,
      col,
      known.has(table + '.' + col) ? 'Finns' : 'Saknas',
      matching.length,
      refs.join(', '),
      candidates || '—',
      check,
      test,
    ])
  }
}
if (keys.size) throw Error('Missing checks')
writeFileSync(folder + '/schemafollow.json', JSON.stringify(result) + '\n', { mode: 0o600 })
console.log(result.length, rows.length, result.filter((r) => r[3] === 'Saknas').length)
