import { normalize } from '../shared/column-utils'
import type { DetectedCustomerColumns } from './types'

const NAME_KEYWORDS = [
  'kundnamn', 'kund namn', 'namn', 'name', 'kund', 'customer', 'customer name',
  'företag', 'foretag', 'company', 'företagsnamn', 'foretagsnamn',
]

const ORG_NUMBER_KEYWORDS = [
  'orgnr', 'org nr', 'organisationsnummer', 'organisationsnr', 'org',
  'personnr', 'personnummer', 'org number', 'organization number',
]

const CUSTOMER_TYPE_KEYWORDS = [
  'kundtyp', 'kund typ', 'typ', 'type', 'customer type', 'customer_type',
]

const EMAIL_KEYWORDS = [
  'epost', 'e post', 'email', 'mail', 'e mail', 'epostadress', 'e postadress', 'mailadress',
]

const PHONE_KEYWORDS = [
  'telefon', 'tel', 'phone', 'mobil', 'mobile', 'telefonnummer', 'mobilnummer',
]

const ADDRESS_LINE1_KEYWORDS = [
  'adress', 'address', 'gatuadress', 'street', 'gata', 'fakturaadress', 'postadress',
  'address line 1', 'address1', 'adressrad 1', 'adress 1', 'adress1',
]

const ADDRESS_LINE2_KEYWORDS = [
  'address line 2', 'address2', 'adressrad 2', 'adress 2', 'adress2', 'c o', 'co',
]

const POSTAL_CODE_KEYWORDS = [
  'postnr', 'postnummer', 'postal code', 'postal_code', 'zip', 'zip code',
]

const CITY_KEYWORDS = ['ort', 'stad', 'city', 'postort']

const COUNTRY_KEYWORDS = ['land', 'country']

const VAT_NUMBER_KEYWORDS = [
  'vat', 'vatnr', 'vat nr', 'vat number', 'momsnummer', 'momsregistreringsnummer',
  'momsregnr', 'moms nr',
]

const PAYMENT_TERMS_KEYWORDS = [
  'betalningsvillkor', 'betalvillkor', 'payment terms', 'kredittid', 'kreditdagar',
  'dagar', 'förfallodagar', 'forfallodagar',
]

const NOTES_KEYWORDS = [
  'anteckning', 'anteckningar', 'notes', 'kommentar', 'kommentarer', 'comment',
  'note', 'beskrivning',
]

/**
 * Detect customer-register columns from headers.
 * Header-only matching: register imports always have headers, and the column
 * structure varies too much to do data-driven fallbacks reliably.
 */
export function detectCustomerColumns(headers: string[]): DetectedCustomerColumns {
  const taken = new Set<number>()

  // Prefer complete headers, then complete words. A plain substring
  // match lets "co" consume "Country" or "Postal code" as address line 2.
  const normalized = headers.map(normalize)
  function find(keywords: string[]) {
    const exact = normalized.findIndex((header, i) => !taken.has(i) && keywords.includes(header))
    const index = exact >= 0 ? exact : normalized.findIndex((header, i) =>
      !taken.has(i) && keywords.some(keyword => (' ' + header + ' ').includes(' ' + keyword + ' ')),
    )
    if (index < 0) return null
    taken.add(index)
    return index
  }

  const customer_type_col = find(CUSTOMER_TYPE_KEYWORDS)
  const name_col = find(NAME_KEYWORDS) ?? -1
  const org_number_col = find(ORG_NUMBER_KEYWORDS)
  const email_col = find(EMAIL_KEYWORDS)
  const phone_col = find(PHONE_KEYWORDS)
  const address_line2_col = find(ADDRESS_LINE2_KEYWORDS)
  const address_line1_col = find(ADDRESS_LINE1_KEYWORDS)
  const postal_code_col = find(POSTAL_CODE_KEYWORDS)
  const city_col = find(CITY_KEYWORDS)
  const country_col = find(COUNTRY_KEYWORDS)
  const vat_number_col = find(VAT_NUMBER_KEYWORDS)
  const payment_terms_col = find(PAYMENT_TERMS_KEYWORDS)
  const notes_col = find(NOTES_KEYWORDS)

  // Confidence: name is required; bonus from how many other columns matched.
  let confidence = 0
  if (name_col >= 0) {
    const matched = [
      org_number_col, email_col, phone_col, address_line1_col,
      postal_code_col, city_col, vat_number_col, payment_terms_col,
    ].filter((c) => c !== null).length
    confidence = 0.55 + Math.min(matched, 6) * 0.075
  }

  return {
    name_col: name_col >= 0 ? name_col : 0,
    org_number_col,
    customer_type_col,
    email_col,
    phone_col,
    address_line1_col,
    address_line2_col,
    postal_code_col,
    city_col,
    country_col,
    vat_number_col,
    payment_terms_col,
    notes_col,
    confidence: Math.min(Math.round(confidence * 100) / 100, 1),
  }
}
