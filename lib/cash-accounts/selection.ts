import type { CashAccount } from '@/types'

const prefix = 'Nordklart:cash-account:'

export function selectedCashAccount(companyId: string, accounts: CashAccount[]) {
  let stored: string | null = null
  try {
    stored = window.sessionStorage.getItem(prefix + companyId)
  } catch {
    // Storage can be disabled. Selection still works within the current view.
  }
  return accounts.find(account => account.ledger_account === stored)
    ?? accounts.find(account => account.is_primary)
    ?? accounts[0]
}

export function rememberCashAccount(companyId: string, ledger: string) {
  try {
    window.sessionStorage.setItem(prefix + companyId, ledger)
  } catch {
    // The preference is optional.
  }
}
