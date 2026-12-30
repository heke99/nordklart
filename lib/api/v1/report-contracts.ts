import { z } from 'zod'
import type {
  BalanceSheetReport, ContinuityCheckResult, IncomeStatementReport, VatDeclaration,
} from '@/types'
import type { ARLedgerReport } from '@/lib/reports/ar-ledger'
import type { AvgifterBasisReport } from '@/lib/reports/avgifter-basis'
import type { GeneralLedgerReport } from '@/lib/reports/general-ledger'
import type { JournalRegisterReport } from '@/lib/reports/journal-register'
import type { MonthlyBreakdown } from '@/lib/reports/monthly-breakdown'
import type { SalaryJournalReport } from '@/lib/reports/salary-journal'
import type { SupplierLedgerReport } from '@/lib/reports/supplier-ledger'
import type { VacationLiabilityReport } from '@/lib/reports/vacation-liability'

// Public v1 names match the report generators, including the camelCase
// payroll reports. These schemas describe data inside the response envelope.
const text = z.string()
const amount = z.number()
const integer = z.number().int()
const period = z.object({ start: text, end: text })
const account = { account_number: text, account_name: text }
const section = z.object({
  title: text, rows: z.array(z.object({ ...account, amount })), subtotal: amount,
})
const movement = { debit: amount, credit: amount }
const totals = { total_debit: amount, total_credit: amount }
const voucher = {
  date: text, voucher_series: text, voucher_number: integer, description: text, source_type: text,
}
const aging = {
  current: amount, days_1_30: amount, days_31_60: amount, days_61_90: amount,
  days_90_plus: amount, total_outstanding: amount,
}
const outstanding = {
  total_outstanding: amount, total_current: amount, total_overdue: amount,
  unpaid_count: integer, unconverted_fx_count: integer,
}
const employee = { employeeId: text, employeeName: text, personnummerLast4: text }
const salary = {
  grossSalary: amount, taxWithheld: amount, netSalary: amount, avgifterAmount: amount,
  vacationAccrual: amount, vacationAccrualAvgifter: amount, totalEmployerCost: amount,
}
const vacation = { accruedAmount: amount, accruedAvgifter: amount, totalLiability: amount }
const reverseCharge = {
  ruta20: amount, ruta21: amount, ruta22: amount, ruta23: amount, ruta24: amount,
  ruta30: amount, ruta31: amount, ruta32: amount,
}
const taxableSales = {
  ruta05: amount, ruta06: amount, ruta07: amount, ruta10: amount,
  ruta11: amount, ruta12: amount, ruta39: amount, ruta40: amount,
}
const vatPeriod = z.enum(['monthly', 'quarterly', 'yearly'])

export const reportResponses = {
  'ar-ledger': z.object({
    ...outstanding,
    entries: z.array(z.object({
      ...aging, customer_id: text, customer_name: text,
      invoices: z.array(z.object({
        invoice_id: text, invoice_number: text, invoice_date: text, due_date: text, total: amount,
        paid_amount: amount, outstanding: amount, outstanding_sek: amount.nullable(), days_overdue: integer, currency: text,
      })),
    })),
  }) satisfies z.ZodType<ARLedgerReport>,
  'supplier-ledger': z.object({
    ...outstanding, entries: z.array(z.object({ ...aging, supplier_id: text, supplier_name: text })),
  }) satisfies z.ZodType<SupplierLedgerReport>,
  'balance-sheet': z.object({
    period, asset_sections: z.array(section), total_assets: amount,
    equity_liability_sections: z.array(section), total_equity_liabilities: amount,
  }) satisfies z.ZodType<BalanceSheetReport>,
  'income-statement': z.object({
    period, revenue_sections: z.array(section), total_revenue: amount,
    expense_sections: z.array(section), total_expenses: amount,
    financial_sections: z.array(section), total_financial: amount, net_result: amount,
  }) satisfies z.ZodType<IncomeStatementReport>,
  'continuity-check': z.object({
    reason: text.optional(), valid: z.boolean(), period_name: text,
    previous_period_name: text.nullable(), checked_accounts: integer,
    discrepancies: z.array(z.object({
      ...account, previous_ub_net: amount, current_ib_net: amount, difference: amount,
    })),
  }) satisfies z.ZodType<ContinuityCheckResult>,
  'general-ledger': z.object({
    period, accounts: z.array(z.object({
      ...account, ...totals, opening_balance: amount, closing_balance: amount,
      lines: z.array(z.object({ ...voucher, ...movement, journal_entry_id: text, balance: amount })),
    })),
  }) satisfies z.ZodType<GeneralLedgerReport>,
  'journal-register': z.object({
    period, ...totals, total_entries: integer,
    entries: z.array(z.object({
      ...voucher, ...totals, status: text, lines: z.array(z.object({ ...account, ...movement })),
    })),
  }) satisfies z.ZodType<JournalRegisterReport>,
  'monthly-breakdown': z.object({
    months: z.array(z.object({ label: text, income: amount, expenses: amount, net: amount })),
  }) satisfies z.ZodType<MonthlyBreakdown>,
  'salary-journal': z.object({
    period: z.object({ year: integer, monthFrom: integer.optional(), monthTo: integer.optional() }),
    totals: z.object(salary),
    rows: z.array(z.object({
      ...employee, ...salary, employmentType: text, periodYear: integer, periodMonth: integer,
      paymentDate: text, avgifterRate: amount, sickDays: amount, vabDays: amount, parentalDays: amount,
      vacationDaysTaken: amount, salaryRunStatus: text,
    })),
  }) satisfies z.ZodType<SalaryJournalReport>,
  'avgifter-basis': z.object({
    year: integer, totals: z.object({ totalBasis: amount, totalAmount: amount }),
    rows: z.array(z.object({
      periodYear: integer, periodMonth: integer, category: text, categoryLabel: text,
      rate: amount, basis: amount, amount, employeeCount: integer,
    })),
  }) satisfies z.ZodType<AvgifterBasisReport>,
  'vacation-liability': z.object({
    asOfDate: text, totals: z.object(vacation),
    rows: z.array(z.object({
      ...employee, ...vacation, vacationRule: text, vacationDaysEntitled: amount, vacationDaysTaken: amount,
      vacationDaysRemaining: amount, vacationDaysSaved: amount, avgifterRate: amount,
    })),
  }) satisfies z.ZodType<VacationLiabilityReport>,
  'vat-declaration': z.object({
    period: period.extend({ type: vatPeriod, year: integer, period: integer }),
    rutor: z.object({
      ...taxableSales, ...reverseCharge, ruta08: amount, ruta35: amount, ruta36: amount, ruta37: amount,
      ruta38: amount, ruta41: amount, ruta42: amount, ruta48: amount, ruta49: amount,
      ruta50: amount, ruta60: amount, ruta61: amount, ruta62: amount,
    }),
    invoiceCount: integer, transactionCount: integer,
    breakdown: z.object({
      invoices: z.object({ ...taxableSales, base25: amount, base12: amount, base6: amount }),
      transactions: z.object({ ruta48: amount }), receipts: z.object({ ruta48: amount }),
      reverseCharge: z.object(reverseCharge),
    }),
    reconciliation: z.object({
      gl_balances: z.record(text, amount),
      unmapped_accounts: z.array(z.object({ account: text, balance: amount })),
      eu_accounts_to_review: z.array(text).optional(), rutor_match_gl: z.boolean(),
    }),
  }) satisfies z.ZodType<VatDeclaration>,
}

const fiscal = z.object({ period_id: z.string().uuid() })
const ledger = z.object({ as_of_date: z.iso.date().optional() })
const payroll = z.object({ year: integer.min(2020).max(2100) })
const month = integer.min(1).max(12)
const accountNumber = text.regex(/^\d{3,8}$/).optional()

export const reportQueries = {
  'ar-ledger': ledger,
  'supplier-ledger': ledger,
  'balance-sheet': fiscal,
  'income-statement': fiscal,
  'continuity-check': fiscal,
  'general-ledger': fiscal.extend({ account_from: accountNumber, account_to: accountNumber }),
  'journal-register': fiscal,
  'monthly-breakdown': fiscal,
  'salary-journal': payroll.extend({ month_from: month.optional(), month_to: month.optional() }),
  'avgifter-basis': payroll,
  'vacation-liability': payroll,
  'vat-declaration': z.object({
    period_type: vatPeriod,
    year: integer.min(2000).max(2100).describe('Calendar year or the year the selected fiscal period ends'),
    period: month.describe('1–12 monthly, 1–4 quarterly, 1 yearly'),
    fiscal_period_id: z.string().uuid().optional().describe(
      'Yearly only. Uses the selected fiscal year. Omit for January through December of year.',
    ),
    accounting_method: z.enum(['accrual', 'cash']).optional().describe(
      'Accepted for compatibility. Ledger posting dates already reflect the accounting method.',
    ),
  }).superRefine((query, ctx) => {
    if (query.period_type === 'quarterly' && query.period > 4) {
      ctx.addIssue({ code: 'custom', path: ['period'], message: 'For quarterly period_type, period must be 1-4.' })
    }
    if (query.period_type === 'yearly' && query.period !== 1) {
      ctx.addIssue({ code: 'custom', path: ['period'], message: 'For yearly period_type, period must be 1.' })
    }
    if (query.fiscal_period_id && query.period_type !== 'yearly') {
      ctx.addIssue({ code: 'custom', path: ['fiscal_period_id'], message: 'Only yearly reports accept fiscal_period_id.' })
    }
  }),
  'trial-balance': fiscal,
  'sie-export': fiscal.extend({ exclude_closing: z.boolean().optional() }),
}
