import type { SupabaseClient } from '@supabase/supabase-js'
import type { SupplierInvoice, SupplierInvoiceItem } from '@/types'
import { itemHasAccrual, suggestBalanceAccount } from './account-suggestions'
import { createSchedulesForSupplierInvoice } from './from-invoices'

type PeriodFields = Pick<SupplierInvoiceItem, 'accrual_period_start' | 'accrual_period_end' | 'accrual_balance_account'>

export function expensePeriodFields(item: PeriodFields & { account_number: string }) {
  if (!itemHasAccrual(item)) return {}
  return {
    accrual_period_start: item.accrual_period_start,
    accrual_period_end: item.accrual_period_end,
    accrual_balance_account: item.accrual_balance_account ?? suggestBalanceAccount('expense', item.account_number),
  }
}

export async function supplierAccrualError(
  supabase: SupabaseClient,
  companyId: string,
  body: { items: PeriodFields[]; paid_with_private_funds?: boolean; reverse_charge?: boolean },
) {
  if (!body.items.some(itemHasAccrual)) return null
  if (body.reverse_charge) return 'Periodisering stöder inte omvänd moms här. Ta bort periodiseringen och hantera den separat.'
  const { data, error } = await supabase.from('company_settings')
    .select('accounting_method, vat_deduction_percent').eq('company_id', companyId).single()
  if (error || !data) return 'Kunde inte kontrollera bokföringsmetod och momsavdrag. Försök igen.'
  if (data.accounting_method !== 'accrual' && !body.paid_with_private_funds) {
    return 'Vid kontantmetoden bokförs fakturan först vid betalning. Hantera periodiseringen separat efter betalningen.'
  }
  if (Number(data.vat_deduction_percent ?? 100) !== 100) {
    return 'Vid begränsad avdragsrätt behöver du fördela även den ej avdragsgilla momsen. Hantera periodiseringen separat.'
  }
  return null
}

// Called outside journal rollback handlers. A missing schedule must never
// detach a committed entry from its invoice or prompt a second registration.
export async function finishSupplierAccruals(
  supabase: SupabaseClient,
  companyId: string,
  userId: string,
  invoice: SupplierInvoice,
  planned: PeriodFields[],
  saved: SupplierInvoiceItem[] | null,
  originId: string | null,
) {
  const count = planned.filter(itemHasAccrual).length
  if (!count) return []
  const incomplete = [{
    code: 'SUPPLIER_ACCRUAL_INCOMPLETE',
    message: 'Fakturan är registrerad men periodiseringen är ofullständig. Kontrollera raderna och schemana under Bokföring → Periodiseringar. Registrera inte fakturan igen.',
  }]
  if (!originId || !saved || saved.filter(itemHasAccrual).length !== count ||
      saved.some(item => !item.id || item.supplier_invoice_id !== invoice.id)) return incomplete
  try {
    const result = await createSchedulesForSupplierInvoice(supabase, companyId, userId, invoice, saved, originId)
    return result.failed ? incomplete : []
  } catch {
    return incomplete
  }
}
