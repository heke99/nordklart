'use client'

import { useState, useRef, useEffect, useMemo, useCallback, useId } from 'react'
import { Input } from '@/components/ui/input'

export interface KommunRate {
  kommun: string
  totalRate: number
  tableNumber: number
}

interface MunicipalityComboboxProps {
  value: string
  /** Fired when a municipality is committed from the list (with its derived table). */
  onSelect: (kommun: string, tableNumber: number, totalRate: number) => void
  /** Fired on free-text edits that don't match a known municipality. */
  onChange: (kommun: string) => void
  needsSelection: boolean
  /** Income year — drives which year's municipal rates are fetched. */
  year: number
  disabled?: boolean
  id?: string
  className?: string
}

const MAX_RESULTS = 50
// Allow the server time for three 10-second provider pages plus delivery.
const LOOKUP_TIMEOUT_MS = 35_000

function validRate(row: KommunRate) {
  return typeof row?.kommun === 'string' && row.kommun.trim().length > 0 &&
    Number.isFinite(row.totalRate) && row.tableNumber >= 29 && row.tableNumber <= 42 &&
    row.tableNumber === Math.ceil(row.totalRate - 0.5)
}

/**
 * Searchable folkbokföringskommun picker. Loads the kommun → skattetabell map
 * from /api/salary/tax-tables/kommuner once, so picking a town auto-fills the
 * tax table. Degrades to a plain free-text field if the list can't be fetched.
 */
export default function MunicipalityCombobox({
  value,
  onSelect,
  onChange,
  needsSelection,
  year,
  disabled,
  id,
  className,
}: MunicipalityComboboxProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = useId()
  const search = value
  const [isOpen, setIsOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const [lookup, setLookup] = useState<{ year: number; rows: KommunRate[] | null }>()
  const [retry, setRetry] = useState(0)
  const rows = lookup?.year === year ? lookup.rows : undefined
  const kommuner = useMemo(() => rows ?? [], [rows])
  const loadFailed = rows === null || rows?.length === 0
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    inputRef.current?.setCustomValidity(!value.trim()
      ? 'Ange folkbokföringskommun.'
      : needsSelection ? 'Välj kommun ur listan eller ange skattetabellen manuellt.' : '')
  }, [value, needsSelection])

  // Load the municipality list once per year
  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS)
    async function load() {
      try {
        const res = await fetch(`/api/salary/tax-tables/kommuner?year=${year}`, {
          signal: controller.signal,
          cache: 'no-store',
        })
        if (!res.ok) throw new Error(`status ${res.status}`)
        const { data } = await res.json()
        if (data?.year !== year || !Array.isArray(data.kommuner) || !data.kommuner.every(validRate)) {
          throw new Error('Invalid municipality response')
        }
        if (!cancelled) setLookup({ year, rows: data.kommuner })
      } catch {
        if (!cancelled) setLookup({ year, rows: null })
      } finally {
        clearTimeout(timeout)
      }
    }
    load()
    return () => {
      cancelled = true
      clearTimeout(timeout)
      controller.abort()
    }
  }, [year, retry])

  const filtered = useMemo(() => {
    const trimmed = search.trim().toLowerCase()
    if (!trimmed) return kommuner.slice(0, MAX_RESULTS)
    return kommuner.filter((k) => k.kommun.toLowerCase().includes(trimmed)).slice(0, MAX_RESULTS)
  }, [kommuner, search])

  const expanded = isOpen && filtered.length > 0 && !disabled
  const active = highlightedIndex < filtered.length ? highlightedIndex : 0

  useEffect(() => {
    if (!isOpen || !listRef.current) return
    const el = listRef.current.querySelector('[data-highlighted="true"]')
    if (el) el.scrollIntoView({ block: 'nearest' })
  }, [highlightedIndex, isOpen])

  const select = useCallback(
    (k: KommunRate) => {
      setHighlightedIndex(0)
      setIsOpen(false)
      onSelect(k.kommun, k.tableNumber, k.totalRate)
    },
    [onSelect]
  )

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!expanded) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        setHighlightedIndex(e.key === 'ArrowUp' ? Math.max(filtered.length - 1, 0) : 0)
        setIsOpen(true)
        e.preventDefault()
      }
      return
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setHighlightedIndex((p) => Math.min(p + 1, filtered.length - 1))
        break
      case 'ArrowUp':
        e.preventDefault()
        setHighlightedIndex((p) => p < 0 ? filtered.length - 1 : Math.max(p - 1, 0))
        break
      case 'Enter':
        if (filtered[active]) {
          e.preventDefault()
          select(filtered[active])
        }
        break
      case 'Escape':
        e.preventDefault()
        setIsOpen(false)
        break
    }
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value
    setHighlightedIndex(0)
    onChange(next)
    if (!isOpen) setIsOpen(true)
  }

  return (
    <div className="relative">
      <Input
        id={id}
        ref={inputRef}
        required
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined}
        aria-activedescendant={expanded && active >= 0 ? listId + '-' + active : undefined}
        aria-describedby={loadFailed ? listId + '-error' : undefined}
        onBlur={() => setIsOpen(false)}
        value={search}
        onChange={handleInputChange}
        onFocus={() => { setHighlightedIndex(-1); setIsOpen(true) }}
        onKeyDown={handleKeyDown}
        placeholder="Sök kommun…"
        autoComplete="off"
        disabled={disabled}
        className={className}
      />

      {expanded && (
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label="Kommuner"
          className="absolute z-50 top-full left-0 mt-1 w-full max-h-[300px] overflow-y-auto rounded-md border border-input bg-card shadow-md"
        >
          {filtered.map((k, i) => {
            const isHighlighted = i === active
            return (
              <button
                key={k.kommun}
                id={listId + '-' + i}
                role="option"
                aria-selected={isHighlighted}
                tabIndex={-1}
                type="button"
                data-highlighted={isHighlighted}
                className={`w-full text-left px-3 py-1.5 text-sm cursor-pointer flex items-baseline justify-between gap-2 ${
                  isHighlighted ? 'bg-primary/10 text-primary' : 'hover:bg-muted/50'
                }`}
                onMouseDown={e => e.preventDefault()}
                onClick={() => select(k)}
                onMouseEnter={() => setHighlightedIndex(i)}
              >
                <span className="min-w-0 break-words">{k.kommun}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  Tabell {k.tableNumber}
                </span>
              </button>
            )
          })}
        </div>
      )}

      {loadFailed && (
        <p role="status" id={listId + '-error'} className="mt-1 text-xs text-muted-foreground">
          {rows === null ? 'Kommunlistan kunde inte hämtas.' : `Det saknas kommunuppgifter för ${year}.`}{' '}
          Skriv kommunnamnet och ange skattetabellen manuellt.{' '}
          <button type="button" className="underline" disabled={disabled} onClick={() => { setLookup(undefined); setRetry(n => n + 1); inputRef.current?.focus() }}>Försök igen</button>
        </p>
      )}
    </div>
  )
}
