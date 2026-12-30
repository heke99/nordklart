import type { AnnotatedCustomerRow } from '@/lib/import/customers/types'
import type { AnnotatedSupplierRow } from '@/lib/import/suppliers/types'

export function RegisterRowDetails({ row }: { row: AnnotatedCustomerRow | AnnotatedSupplierRow }) {
  const defaults = 'customer_type' in row && row.duplicate_match ? row.defaulted_fields : undefined
  const fields: [string, string | null][] = [
    ['E-post', row.email],
    ['Telefon', row.phone],
    ['Momsregistreringsnummer', row.vat_number],
    ['Betalningsvillkor', defaults?.includes('default_payment_terms') ? 'Behåll befintliga' : `${row.default_payment_terms} dagar`],
    ['Anteckningar', row.notes],
  ]
  if ('supplier_type' in row) {
    fields.push(
      ['Bankgiro', row.bankgiro],
      ['Plusgiro', row.plusgiro],
      ['Bankkonto', row.bank_account],
      ['IBAN', row.iban],
      ['BIC', row.bic],
      ['Valuta', row.default_currency],
    )
  }
  return (
    <td className="min-w-52 px-3 py-1.5 break-words">
      <div>
        {[row.address_line1, row.address_line2, row.postal_code, row.city, defaults?.includes('country') ? null : row.country]
          .filter(Boolean)
          .join(', ')}
      </div>
      <details>
        <summary className="cursor-pointer text-xs">Fler uppgifter</summary>
        <dl className="text-xs">
          {fields.map(
            ([label, value]) =>
              value && (
                <div key={label} className="mt-1">
                  <dt className="font-medium">{label}</dt>
                  <dd>{value}</dd>
                </div>
              ),
          )}
        </dl>
      </details>
    </td>
  )
}
