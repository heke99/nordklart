'use client'

import { useEffect, useId, useState } from 'react'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useCompany } from '@/contexts/CompanyContext'
import type { CashAccount } from '@/types'
import { rememberCashAccount, selectedCashAccount } from '@/lib/cash-accounts/selection'

interface Props {
  /** Use the parent's list when supplied. null means it is still loading. */
  accounts?: CashAccount[] | null
  /**
   * Current selection — a BAS ledger account number ('1930', '1932', …).
   * `null` would only be meaningful if "all accounts" were an option, which
   * isn't currently supported (reconciliation is always single-account).
   */
  value: string
  onChange: (accountNumber: string) => void
  /**
   * Optional label above the select. Pass null to render without a label.
   */
  label?: string | null
  /**
   * Called once after the initial fetch completes so callers can suppress a
   * skeleton until the selector is ready.
   */
  onReady?: () => void
  className?: string
}

/**
 * Cash account selector for reconciliation, drift, and any UI that scopes a
 * read to a particular settlement account (1930 SEK, 1932 EUR, …).
 *
 * Loads /api/cash-accounts for the active company, persists the last selection
 * per company in sessionStorage, and renders the same Select primitive as the
 * fiscal-year picker so the UX stays consistent.
 *
 * sessionStorage (not localStorage) so the selection clears when the tab/
 * session ends. The data is a UI preference, not a credential; persisting
 * which BAS account a company uses across sessions in browser storage would
 * couple company id + financial account reference for the lifetime of the
 * browser profile (GDPR Art. 25(2) data minimisation, ISO 27001 A.8.12).
 */
export function CashAccountSelector({
  value,
  accounts: suppliedAccounts,
  onChange,
  label = 'Konto',
  onReady,
  className,
}: Props) {
  const { company } = useCompany()
  const triggerId = useId()
  const [localAccounts, setLocalAccounts] = useState<CashAccount[] | null>(null)
  const managed = suppliedAccounts !== undefined
  const source = managed ? suppliedAccounts : localAccounts
  const loaded = source != null
  const accounts = source ?? []

  useEffect(() => {
    if (managed) return
    if (!company?.id) {
      onReady?.()
      return
    }
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch('/api/cash-accounts')
        if (!res.ok) throw new Error('Cash account service unavailable')
        const { data } = await res.json()
        if (cancelled) return
        const fetched: CashAccount[] = Array.isArray(data) ? data : []
        setLocalAccounts(fetched)
        const selected = selectedCashAccount(company.id, fetched)
        if (selected && selected.ledger_account !== value) onChange(selected.ledger_account)
      } catch {
        if (!cancelled) setLocalAccounts([])
      } finally {
        if (!cancelled) onReady?.()
      }
    })()
    return () => {
      cancelled = true
    }
  // onReady excluded — lifecycle callback, shouldn't retrigger on parent renders.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company?.id, managed])

  const handleChange = (next: string) => {
    if (company?.id) rememberCashAccount(company.id, next)
    onChange(next)
  }

  // Fallback when the table is empty (fresh company, no PSD2 connections yet):
  // show a single hardcoded '1930' option so the rest of the UI still works.
  const options = accounts.length > 0
    ? accounts.map(a => ({
        value: a.ledger_account,
        label: `${a.ledger_account} ${a.name ?? a.iban ?? a.currency}`,
      }))
    : [{ value: '1930', label: '1930 Bankkonto' }]

  return (
    <div className={className}>
      {label && <Label htmlFor={triggerId}>{label}</Label>}
      <div className={`flex items-center gap-2 ${label ? 'mt-1' : ''}`}>
        <Select
          value={value}
          onValueChange={handleChange}
          disabled={!loaded && accounts.length === 0}
        >
          <SelectTrigger id={triggerId} aria-label={label ? undefined : 'Konto'} className="w-full sm:w-[280px]">
            <SelectValue placeholder={loaded ? 'Välj konto' : 'Laddar…'} />
          </SelectTrigger>
          <SelectContent>
            {options.map(o => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}
