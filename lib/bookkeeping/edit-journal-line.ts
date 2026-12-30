import { roundOre, sumOre } from '@/lib/money'
import type { CreateJournalEntryLineInput, JournalEntryLine } from '@/types'

export type FormLine = Omit<CreateJournalEntryLineInput, 'debit_amount' | 'credit_amount' | 'line_description'> & {
  debit_amount: string
  credit_amount: string
  line_description: string
  originalAccount?: string
}

export function editableLine(line: JournalEntryLine): FormLine {
  return {
    originalAccount: line.account_number,
    account_number: line.account_number,
    debit_amount: Number(line.debit_amount) ? String(Number(line.debit_amount)) : '',
    credit_amount: Number(line.credit_amount) ? String(Number(line.credit_amount)) : '',
    line_description: line.line_description ?? '',
    cost_center: line.cost_center ?? undefined,
    project: line.project ?? undefined,
    tax_code: line.tax_code ?? undefined,
    currency: line.currency || undefined,
    amount_in_currency: line.amount_in_currency == null ? undefined : Number(line.amount_in_currency),
    exchange_rate: line.exchange_rate == null ? undefined : Number(line.exchange_rate),
  }
}

export function formTotal(lines: FormLine[], field: 'debit_amount' | 'credit_amount') {
  return sumOre(lines.map(l => roundOre(Number(l[field]))))
}

export function journalLineInput(line: FormLine): CreateJournalEntryLineInput {
  return {
    account_number: line.account_number,
    debit_amount: roundOre(Number(line.debit_amount)),
    credit_amount: roundOre(Number(line.credit_amount)),
    line_description: line.line_description || undefined,
    cost_center: line.cost_center || undefined,
    project: line.project || undefined,
    tax_code: line.tax_code || undefined,
    currency: line.currency,
    amount_in_currency: line.amount_in_currency,
    exchange_rate: line.exchange_rate,
  }
}
