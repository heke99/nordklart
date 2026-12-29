'use client'

import { allocateRepresentationVat, isRepresentationAccount, representationWarnings } from '@/lib/vat/representation'
import AccrualPeriodControl from '@/components/bookkeeping/AccrualPeriodControl'
import { suggestBalanceAccount } from '@/lib/bookkeeping/accruals/account-suggestions'
import { countCalendarMonths } from '@/lib/bookkeeping/accruals/compute'
import { getFoodVatRate } from '@/lib/vat/food-vat'
import { roundOre } from '@/lib/money'
import { stockholmToday } from '@/lib/dates/stockholm'
import { useState, useEffect, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useForm, Controller, useFieldArray } from 'react-hook-form'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import AiFilledIndicator from '@/components/ui/ai-filled-indicator'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { useToast } from '@/components/ui/use-toast'
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog'
import { SupplierInvoiceReviewContent } from '@/components/suppliers/SupplierInvoiceReviewContent'
import AccountCombobox from '@/components/bookkeeping/AccountCombobox'
import { getAccountDescription } from '@/lib/bookkeeping/account-descriptions'
import { getErrorMessage } from '@/lib/errors/get-error-message'
import { cn, formatCurrency } from '@/lib/utils'
import { useUnsavedChanges } from '@/lib/hooks/use-unsaved-changes'
import { useCanWrite } from '@/lib/hooks/use-can-write'
import BankTransactionPicker from '@/components/transactions/BankTransactionPicker'
import { ArrowLeft, Plus, Trash2, ChevronDown, Loader2, Lock, AlertCircle, MessageCircle, Link2 } from 'lucide-react'
import type { Supplier, BASAccount, VatTreatment, EntityType, InvoiceExtractionResult, FiscalPeriod } from '@/types'

interface LineItem {
  description: string
  amount: number
  account_number: string
  vat_rate: number
  // Self-assessed VAT rate for omvänd skattskyldighet (0.25/0.12/0.06). Only
  // meaningful when reverse_charge is on; the line's vat_rate is then 0.
  reverse_charge_rate?: number
  accrual_period_start?: string
  accrual_period_end?: string
  accrual_balance_account?: string
}

// The existing invoice surfaced on a duplicate-number conflict, used to drive
// the resolution dialog (open it / uncredit-and-retry).
interface ExistingSupplierInvoice {
  id: string
  supplier_invoice_number: string
  status: string
  credit_note_id: string | null
}

// Canonical create/convert response. On failure `error` is the structured
// envelope's inner object ({ code, message, details }); a few legacy convert
// paths still return a flat string, so accept both.
interface CreateResult {
  warnings?: Array<{ code: string; message: string }>
  data?: { id: string; arrival_number: number }
  error?:
    | string
    | {
        code?: string
        message?: string
        message_en?: string
        details?: { existing?: ExistingSupplierInvoice | null }
      }
}

interface FormData {
  supplier_id: string
  supplier_invoice_number: string
  invoice_date: string
  due_date: string
  delivery_date: string
  currency: string
  exchange_rate: string
  reverse_charge: boolean
  payment_reference: string
  notes: string
  representation_persons: string
  representation_participants: string
  representation_context: string
  representation_date: string
  paid_with_private_funds: boolean
  items: LineItem[]
}

interface NewSupplierForm {
  name: string
  supplier_type: string
  org_number: string
  vat_number: string
  address_line1: string
  bankgiro: string
  plusgiro: string
  default_expense_account: string
}

function RequiredMark() {
  return <span className="text-destructive ml-0.5" aria-hidden="true">*</span>
}

function formatAmount(amount: number): string {
  return amount.toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function inferVatTreatment(items: LineItem[], reverseCharge: boolean): VatTreatment {
  if (reverseCharge) return 'reverse_charge'

  const rates = new Set(items.map((i) => i.vat_rate))
  if (rates.size === 1) {
    const rate = rates.values().next().value!
    if (rate === 0.25) return 'standard_25'
    if (rate === 0.12) return 'reduced_12'
    if (rate === 0.06) return 'reduced_6'
    if (rate === 0) return 'exempt'
  }

  return 'standard_25'
}

// AI returns VAT as integer percent (25, 12, 6, 0). The form stores decimals.
function vatRateFromAi(rate: number | null | undefined): number {
  if (rate == null) return 0.25
  if (rate === 25) return 0.25
  if (rate === 12) return 0.12
  if (rate === 6) return 0.06
  return 0
}

function rateToPctString(rate: number): string {
  const pct = Math.round(rate * 10000) / 100
  return Number.isFinite(pct) ? String(pct) : ''
}

const VAT_RATE_PRESETS = [0.25, 0.12, 0.06, 0]

function VatRateCell({ rowLabel, value, onChange }: { rowLabel: string; value: number; onChange: (v: number) => void }) {
  const t = useTranslations('supplier_invoice_editor')
  const inputRef = useRef<HTMLInputElement>(null)
  // Local draft so the user can type "12," or "12." mid-keystroke without the
  // controlled input snapping back to a parsed integer.
  const [draft, setDraft] = useState(() => rateToPctString(value))

  // Re-sync from form value only when the field isn't focused — keeps AI
  // prefill / supplier defaults / dropdown picks flowing in without clobbering
  // active typing.
  useEffect(() => {
    if (document.activeElement !== inputRef.current) {
      setDraft(rateToPctString(value))
    }
  }, [value])

  return (
    <div className="flex items-center gap-1">
      <div className="relative flex-1">
        <Input
          ref={inputRef}
          type="text"
          inputMode="decimal"
          value={draft}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={() => setDraft(rateToPctString(value))}
          onChange={(e) => {
            const raw = e.target.value
            // Strict whitelist: digits with at most one decimal separator.
            // Blocks "2-22", "100-2", "1.2.3", letters, signs — the keystroke
            // is dropped before reaching the draft.
            if (raw !== '' && !/^\d*[.,]?\d*$/.test(raw)) return
            const normalized = raw.replace(',', '.')
            if (normalized === '' || normalized === '.') {
              setDraft(raw)
              onChange(0)
              return
            }
            const parsed = parseFloat(normalized)
            if (!Number.isFinite(parsed)) {
              setDraft(raw)
              return
            }
            const clamped = Math.min(100, Math.max(0, parsed))
            // Snap the draft back when the parsed value falls outside [0, 100]
            // so the input can never display a rate the form won't apply.
            setDraft(clamped === parsed ? raw : String(clamped))
            onChange(clamped / 100)
          }}
          className="text-right tabular-nums pr-6"
          aria-label={`${t('col_vat_rate')}, ${rowLabel}`}
        />
        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">
          %
        </span>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            aria-label={`${t('vat_rate_presets_aria')}, ${rowLabel}`}
          >
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-[6rem]">
          {VAT_RATE_PRESETS.map((preset) => (
            <DropdownMenuItem
              key={preset}
              onSelect={() => onChange(preset)}
              className="justify-end tabular-nums"
            >
              {Math.round(preset * 100)} %
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

// Self-assessment rate picker shown in place of the Momssats cell when an
// invoice is reverse charge. The supplier charges no VAT (the line vat_rate is
// 0); this is the Swedish statutory rate the buyer self-assesses at — 25%
// huvudregeln for EU services, 12%/6% for reduced-rated services (ML 6 kap 34 §).
function RcRateSelect({ rowLabel, value, onChange }: { rowLabel: string; value: number; onChange: (v: number) => void }) {
  const t = useTranslations('supplier_invoice_editor')
  return (
    <Select value={String(value ?? 0.25)} onValueChange={(v) => onChange(parseFloat(v))}>
      <SelectTrigger className="h-9 tabular-nums" aria-label={`${t('col_rc_vat_rate')}, ${rowLabel}`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="0.25" className="tabular-nums">25 %</SelectItem>
        <SelectItem value="0.12" className="tabular-nums">12 %</SelectItem>
        <SelectItem value="0.06" className="tabular-nums">6 %</SelectItem>
      </SelectContent>
    </Select>
  )
}

const EMPTY_NEW_SUPPLIER: NewSupplierForm = {
  name: '',
  supplier_type: 'swedish_business',
  org_number: '',
  vat_number: '',
  address_line1: '',
  bankgiro: '',
  plusgiro: '',
  default_expense_account: '',
}

export default function NewSupplierInvoicePage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const inboxItemId = searchParams.get('inbox_item_id')
  const { canWrite } = useCanWrite()
  const { toast } = useToast()
  const t = useTranslations('supplier_invoice_editor')

  // When opened from an invoice-inbox item, every redirect should land the
  // user back in the inbox so they can pick the next document. Outside the
  // inbox flow, preserve the original behavior (detail page when we have an
  // invoice id, otherwise the list).
  const afterCreate = (invoiceId?: string) =>
    inboxItemId
      ? '/e/general/invoice-inbox'
      : invoiceId
        ? `/supplier-invoices/${invoiceId}`
        : '/supplier-invoices'

  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [suppliersLoaded, setSuppliersLoaded] = useState(false)
  const [accounts, setAccounts] = useState<BASAccount[]>([])
  const [entityType, setEntityType] = useState<EntityType | null>(null)
  const [accountingMethod, setAccountingMethod] = useState<'accrual' | 'cash'>('accrual')
  const [deductionPercent, setDeductionPercent] = useState(100)
  const [periods, setPeriods] = useState<FiscalPeriod[]>([])
  const [periodsLoaded, setPeriodsLoaded] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [showReview, setShowReview] = useState(false)
  const [pendingData, setPendingData] = useState<FormData | null>(null)
  const [showNewSupplier, setShowNewSupplier] = useState(false)
  const supplierTrigger = useRef<HTMLButtonElement>(null)
  const supplierOpener = useRef<HTMLButtonElement | null>(null)
  const [isCreatingSupplier, setIsCreatingSupplier] = useState(false)
  const [pendingSupplierSelect, setPendingSupplierSelect] = useState<string | null>(
    () => inboxItemId ? null : searchParams.get('supplier_id')
  )
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [newSupplier, setNewSupplier] = useState<NewSupplierForm>(EMPTY_NEW_SUPPLIER)

  // Inbox/AI state
  const [extractedData, setExtractedData] = useState<InvoiceExtractionResult | null>(null)
  const [originalExtracted, setOriginalExtracted] = useState<InvoiceExtractionResult | null>(null)
  const [hasMatchedSupplier, setHasMatchedSupplier] = useState(false)
  const [isLoadingInbox, setIsLoadingInbox] = useState(!!inboxItemId)
  const [hasPrefilled, setHasPrefilled] = useState(false)

  // Match-on-create state
  const [showBankPicker, setShowBankPicker] = useState(false)
  const [pendingTransactionId, setPendingTransactionId] = useState<string | null>(null)
  // The button's onClick and the form's onSubmit run in the same React event
  // batch, so a `useState`-backed submitMode would still hold the previous
  // render's value when onSubmit reads it. A ref bridges the two synchronous
  // handlers; the matching state mirror only drives the review-dialog UI.
  const submitModeRef = useRef<'register' | 'register_and_match'>('register')

  // Conflict state for duplicate-supplier-invoice-number
  const [conflict, setConflict] = useState<{
    message: string
    existing: ExistingSupplierInvoice | null
  } | null>(null)
  const [isResolvingConflict, setIsResolvingConflict] = useState(false)
  // Set when expense accounts were proposed from the supplier's history or default account.
  const [accountsProposedFrom, setAccountsProposedFrom] = useState<'history' | 'default' | null>(null)
  const invoiceNumberInputRef = useRef<HTMLInputElement | null>(null)

  const { register, control, handleSubmit, watch, setValue, getValues, reset, formState: { isDirty } } = useForm<FormData>({
    defaultValues: {
      supplier_id: '',
      supplier_invoice_number: '',
      invoice_date: stockholmToday(),
      due_date: '',
      delivery_date: '',
      currency: 'SEK',
      exchange_rate: '',
      reverse_charge: false,
      payment_reference: '',
      notes: '',
      paid_with_private_funds: searchParams.get('paid_with_private_funds') === 'true',
      representation_persons: '',
      representation_participants: '',
      representation_context: '',
      representation_date: '',
      items: [{ description: '', amount: 0, account_number: '', vat_rate: 0.25, reverse_charge_rate: 0.25 }],
    },
  })

  useUnsavedChanges(isDirty)

  const { fields, append, remove, replace } = useFieldArray({ control, name: 'items' })
  const watchedItems = watch('items')
  const watchedSupplierId = watch('supplier_id')
  const watchedCurrency = watch('currency')
  const watchedPaidPrivately = watch('paid_with_private_funds')
  const watchedReverseCharge = watch('reverse_charge')
  // Watched values used to decide whether the AI-filled indicator should
  // still be visible. Once the user edits a field, its value no longer
  // matches what the extractor wrote, and the dot fades out.
  const watchedInvoiceNumber = watch('supplier_invoice_number')
  const watchedInvoiceDate = watch('invoice_date')
  const watchedDueDate = watch('due_date')
  const watchedPaymentReference = watch('payment_reference')
  // Returns true when the field currently matches whatever the AI wrote
  // when the form first loaded. Edits diverge it, hiding the dot.
  function stillFromAi(value: string | null | undefined, original: string | null | undefined): boolean {
    if (!original) return false
    return (value ?? '') === (original ?? '')
  }
  const aiFlags = {
    invoiceNumber: stillFromAi(watchedInvoiceNumber, originalExtracted?.invoice?.invoiceNumber ?? null),
    invoiceDate: stillFromAi(watchedInvoiceDate, originalExtracted?.invoice?.invoiceDate ?? null),
    dueDate: stillFromAi(watchedDueDate, originalExtracted?.invoice?.dueDate ?? null),
    paymentReference: stillFromAi(
      watchedPaymentReference,
      originalExtracted?.invoice?.paymentReference ?? null,
    ),
  }

  const isEF = entityType === 'enskild_firma'

  // Out-of-period guard (mirrors the manual voucher form). A registration JE is
  // only posted at registration time under the accrual method or when the
  // invoice is marked paid privately — cash method books at payment, so an
  // out-of-period date is fine there and we stay quiet. periodsLoaded gates the
  // warning so it never flashes before the fiscal periods have been fetched.
  const willBookAtRegistration = accountingMethod === 'accrual' || watchedPaidPrivately
  const invoiceDateOutsidePeriod =
    periodsLoaded &&
    !!watchedInvoiceDate &&
    !periods.some((p) => watchedInvoiceDate >= p.period_start && watchedInvoiceDate <= p.period_end)
  const showNoPeriodWarning = willBookAtRegistration && invoiceDateOutsidePeriod

  useEffect(() => {
    fetchSuppliers()
    fetchAccounts()
    fetchEntityType()
    fetchPeriods()
  }, [])

  // One-shot: load inbox item and prefill form. Runs after suppliers are
  // loaded so we can resolve matched_supplier_id to a real picker value.
  // Gate on `suppliersLoaded`, not `suppliers.length > 0` — otherwise the
  // effect never fires for users who haven't booked a supplier yet and
  // the "Laddar uppgifter från inkorgen…" spinner sticks forever.
  useEffect(() => {
    if (!inboxItemId || hasPrefilled || !suppliersLoaded) return
    let cancelled = false

    ;(async () => {
      try {
        const res = await fetch(`/api/extensions/ext/invoice-inbox/items/${inboxItemId}`)
        const json = await res.json()
        if (cancelled) return
        if (!res.ok) {
          toast({
            title: t('inbox_load_failed_title'),
            description: json?.error || t('inbox_load_failed_description'),
            variant: 'destructive',
          })
          setIsLoadingInbox(false)
          return
        }

        const item = json.data as {
          id: string
          extracted_data: InvoiceExtractionResult | null
          matched_supplier_id: string | null
          document_id: string | null
        }
        const extracted = item.extracted_data
        if (!extracted) {
          setIsLoadingInbox(false)
          setHasPrefilled(true)
          return
        }

        setExtractedData(extracted)
        setOriginalExtracted(extracted)

        // Supplier
        if (item.matched_supplier_id && suppliers.find((s) => s.id === item.matched_supplier_id)) {
          setValue('supplier_id', item.matched_supplier_id)
          setHasMatchedSupplier(true)
        }

        // Scalar invoice fields
        if (extracted.invoice?.invoiceNumber) {
          setValue('supplier_invoice_number', extracted.invoice.invoiceNumber)
        }
        if (extracted.invoice?.invoiceDate) {
          setValue('invoice_date', extracted.invoice.invoiceDate)
        }
        if (extracted.invoice?.dueDate) {
          setValue('due_date', extracted.invoice.dueDate)
        }
        if (extracted.invoice?.paymentReference) {
          setValue('payment_reference', extracted.invoice.paymentReference)
        }
        if (extracted.invoice?.currency) {
          setValue('currency', extracted.invoice.currency)
        }

        // Line items: keep the single empty default if AI returned nothing,
        // otherwise replace it with the extracted lines.
        if (extracted.lineItems && extracted.lineItems.length > 0) {
          replace(
            extracted.lineItems.map((li) => ({
              description: li.description || '',
              amount: typeof li.lineTotal === 'number' ? li.lineTotal : 0,
              // Filled from the supplier's booking history once the supplier
              // is known (see the booking-proposal effect below).
              account_number: '',
              vat_rate: vatRateFromAi(li.vatRate),
            })),
          )
        }

        // Treat the AI prefill as the new baseline — otherwise the unsaved-
        // changes prompt fires the moment the user navigates away, even if
        // they didn't touch anything.
        reset(getValues())
        setHasPrefilled(true)
      } catch (err) {
        if (cancelled) return
        toast({
          title: t('inbox_load_failed_title'),
          description: err instanceof Error ? err.message : t('unknown_error'),
          variant: 'destructive',
        })
      } finally {
        if (!cancelled) setIsLoadingInbox(false)
      }
    })()

    return () => {
      cancelled = true
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inboxItemId, suppliersLoaded, suppliers])

  // Auto-fill due date and defaults when supplier is selected — but never
  // overwrite a value the AI already filled in for us.
  useEffect(() => {
    if (!watchedSupplierId) return
    const supplier = suppliers.find((s) => s.id === watchedSupplierId)
    if (!supplier) return

    const invoiceDate = watch('invoice_date')
    const currentDue = watch('due_date')
    if (invoiceDate && !currentDue) {
      const due = new Date(invoiceDate)
      due.setUTCDate(due.getUTCDate() + supplier.default_payment_terms)
      setValue('due_date', due.toISOString().split('T')[0])
    }
    // Propose expense accounts from how this supplier was booked before
    // (falling back to its default account). Only rows without an account
    // are filled, so nothing the user chose is overwritten.
    void (async () => {
      try {
        const res = await fetch(`/api/supplier-invoices/booking-proposal?supplier_id=${watchedSupplierId}`)
        if (!res.ok) return
        const { data: suggestion } = (await res.json()) as {
          data: { byVatRate: Record<string, string>; primary: string | null; historyLines: number }
        }
        let filled = 0
        getValues('items').forEach((row, index) => {
          if (row.account_number) return
          const account = suggestion.byVatRate[Number(row.vat_rate ?? 0).toFixed(2)] ?? suggestion.primary
          if (account) {
            setValue(`items.${index}.account_number`, account, { shouldDirty: false })
            filled += 1
          }
        })
        if (filled > 0) setAccountsProposedFrom(suggestion.historyLines > 0 ? 'history' : 'default')
      } catch {
        // No proposal: the user picks the accounts.
      }
    })()
    if (supplier.default_currency && watch('currency') === 'SEK') {
      setValue('currency', supplier.default_currency)
    }
    if (supplier.supplier_type === 'eu_business' && !getValues('paid_with_private_funds') && !getValues('items').some(row => isRepresentationAccount(row.account_number))) {
      setValue('reverse_charge', true)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchedSupplierId, suppliers])

  // Scope every observation (including a manual one) to its currency and
  // invoice date. An older response must never replace a manual edit.
  const userTouchedRateRef = useRef(false)
  const [fxStatus, setFxStatus] = useState<'loading' | 'missing' | 'unavailable' | 'manual' | 'verified' | 'invalid'>('loading')
  const [observedDate, setObservedDate] = useState('')
  const [retryRate, setRetryRate] = useState(0)
  useEffect(() => {
    userTouchedRateRef.current = false
    setValue('exchange_rate', '')
    if (watchedCurrency === 'SEK') return
    const controller = new AbortController()
    async function lookup() {
      setObservedDate('')
      if (!watchedInvoiceDate) {
        setFxStatus('invalid')
        return
      }
      setFxStatus('loading')
      try {
        const query = new URLSearchParams({ currency: watchedCurrency, date: watchedInvoiceDate })
        const res = await fetch(`/api/currency/rate?${query}`, { signal: controller.signal })
        const data = res.ok ? (await res.json()).data : null
        if (controller.signal.aborted || userTouchedRateRef.current) return
        if (data?.currency !== watchedCurrency || data?.requested_date !== watchedInvoiceDate ||
            data?.source !== 'riksbanken' || !Number.isFinite(data?.rate) || data.rate <= 0 ||
            !data.date || data.date > watchedInvoiceDate) {
          setFxStatus(res.status === 404 ? 'missing' : res.status === 400 ? 'invalid' : 'unavailable')
          return
        }
        setObservedDate(data.date)
        setFxStatus('verified')
        setValue('exchange_rate', String(data.rate))
      } catch {
        if (!controller.signal.aborted && !userTouchedRateRef.current) setFxStatus('unavailable')
      }
    }
    void lookup()
    return () => controller.abort()
  }, [watchedCurrency, watchedInvoiceDate, setValue, retryRate])

  // The URL is only a request. Select only suppliers in the active company's
  // current list. A deleted/archived id must not fall through to a namesake.
  const requestedSupplierMissing = suppliersLoaded && !inboxItemId && !!searchParams.get('supplier_id')
    && !watchedSupplierId && !suppliers.some(s => s.id === searchParams.get('supplier_id'))

  // Auto-select newly created supplier once it shows up in the list
  useEffect(() => {
    if (pendingSupplierSelect && suppliers.find((s) => s.id === pendingSupplierSelect)) {
      setValue('supplier_id', pendingSupplierSelect, { shouldDirty: true, shouldValidate: true })
      setPendingSupplierSelect(null)
    }
  }, [suppliers, pendingSupplierSelect, setValue])

  async function fetchSuppliers() {
    try {
      const res = await fetch('/api/suppliers')
      const { data } = await res.json()
      setSuppliers(data || [])
    } finally {
      setSuppliersLoaded(true)
    }
  }

  async function fetchAccounts() {
    const res = await fetch('/api/bookkeeping/accounts')
    const { data } = await res.json()
    setAccounts(data || [])
  }

  async function fetchEntityType() {
    try {
      const res = await fetch('/api/settings')
      const { data } = await res.json()
      if (data?.entity_type) setEntityType(data.entity_type)
      setDeductionPercent(Number(data?.vat_deduction_percent ?? 100))
      // Cash method books at payment, not registration — drives whether the
      // out-of-period warning is relevant (see willBookAtRegistration below).
      if (data?.accounting_method === 'cash' || data?.accounting_method === 'accrual') {
        setAccountingMethod(data.accounting_method)
      }
    } catch {
      // Never assume an owner account if settings cannot be loaded.
    }
  }

  async function fetchPeriods() {
    try {
      const res = await fetch('/api/bookkeeping/fiscal-periods')
      const { data } = await res.json()
      setPeriods(data || [])
    } catch {
      // Non-critical — the server still hard-blocks an out-of-period booking.
    } finally {
      setPeriodsLoaded(true)
    }
  }

  function handleAccountChange(index: number, accountNumber: string) {
    setValue(`items.${index}.account_number`, accountNumber)
    const currentDesc = watch(`items.${index}.description`)
    if (!currentDesc && accountNumber.length === 4) {
      const desc = getAccountDescription(accountNumber)
      if (desc) setValue(`items.${index}.description`, desc.name)
    }
  }

  const itemTotals = (watchedItems || []).map((item) => {
    const lineTotal = roundOre(item.amount || 0)
    // Reverse charge: VAT is self-assessed at reverse_charge_rate (25% default),
    // not the line's vat_rate (which is 0 — the supplier charged nothing).
    const effectiveRate = watchedReverseCharge ? (item.reverse_charge_rate ?? 0.25) : (item.vat_rate || 0)
    const vatAmount = roundOre(lineTotal * effectiveRate)
    return { lineTotal, vatAmount }
  })
  const subtotal = itemTotals.reduce((sum, t) => sum + t.lineTotal, 0)
  const totalVat = itemTotals.reduce((sum, t) => sum + t.vatAmount, 0)
  // Reverse charge: supplier never invoices VAT, so it doesn't roll into the
  // payable total. The VAT is still nordklart for via 2614 / 2645 in
  // bookkeeping — the line stays in the breakdown for transparency.
  const payableVat = watchedReverseCharge ? 0 : totalVat
  const total = roundOre(subtotal + payableVat)
  const hasMeal = watchedItems.some(item => isRepresentationAccount(item.account_number))
  const persons = Number(watch('representation_persons'))
  const participants = watch('representation_participants')
  const context = watch('representation_context')
  const occasion = watch('representation_date')
  const rate = watchedCurrency === 'SEK' ? 1 : Number(watch('exchange_rate'))
  const validCount = Number.isInteger(persons) && persons > 0 && persons <= 10000
  const mealError = hasMeal && (!validCount || !participants.trim() || !context.trim() || !occasion ||
    watchedReverseCharge || !(rate > 0))
  const accrualReason = !willBookAtRegistration ? 'Vid kontantmetoden hanteras periodisering separat efter betalningen.'
    : watchedReverseCharge ? 'Hantera periodisering av omvänd moms separat.'
    : deductionPercent !== 100 ? 'Vid begränsad avdragsrätt behöver även ej avdragsgill moms fördelas separat.'
    : null
  const invalidAccrual = watchedItems.some(item => {
    if (!item.accrual_balance_account) return false
    const start = item.accrual_period_start
    const end = item.accrual_period_end
    if (accrualReason || !start || !end || end < start || !/^[4-8]\d{3}$/.test(item.account_number) ||
        isRepresentationAccount(item.account_number) || !(rate > 0)) return true
    try {
      const months = countCalendarMonths(start, end)
      return months < 2 || months > 120 || roundOre(item.amount * rate) < months / 100
    } catch { return true }
  })
  const blocked = invalidAccrual || mealError || !entityType || (watchedPaidPrivately && watchedReverseCharge)
  const allocation = allocateRepresentationVat(
    watchedItems.map((item, index) => ({
      ...item, line_total: itemTotals[index].lineTotal, vat_amount: itemTotals[index].vatAmount,
    })),
    validCount ? persons : 0, rate > 0 ? rate : 1,
  )
  const bookedCost = roundOre(subtotal + allocation.movedToCost)
  const deductibleVat = roundOre(totalVat - allocation.movedToCost)
  const mealWarning = representationWarnings(allocation.movedToCost, watchedCurrency)[0]?.message

  // Show the AI-suggested supplier card when we have an inbox item, the AI
  // surfaced a supplier name, and we couldn't match it to an existing record.
  const showAISupplierHint =
    !!extractedData?.supplier?.name &&
    !hasMatchedSupplier &&
    !watchedSupplierId

  function openSupplierDialogPrefilled(event: React.MouseEvent<HTMLButtonElement>) {
    supplierOpener.current = event.currentTarget
    setNewSupplier({
      name: extractedData?.supplier?.name || '',
      supplier_type: 'swedish_business',
      org_number: extractedData?.supplier?.orgNumber || '',
      vat_number: extractedData?.supplier?.vatNumber || '',
      address_line1: extractedData?.supplier?.address || '',
      bankgiro: extractedData?.supplier?.bankgiro || '',
      plusgiro: extractedData?.supplier?.plusgiro || '',
      default_expense_account: '',
    })
    setShowNewSupplier(true)
  }

  function openSupplierDialogBlank() {
    supplierOpener.current = supplierTrigger.current
    setNewSupplier(EMPTY_NEW_SUPPLIER)
    setShowNewSupplier(true)
  }

  async function handleCreateSupplier() {
    if (!newSupplier.name.trim()) {
      toast({ title: t('name_missing_title'), description: t('name_missing_description'), variant: 'destructive' })
      return
    }
    setIsCreatingSupplier(true)

    const payload: Record<string, unknown> = {
      name: newSupplier.name,
      supplier_type: newSupplier.supplier_type,
    }
    if (newSupplier.org_number) payload.org_number = newSupplier.org_number
    if (newSupplier.vat_number) payload.vat_number = newSupplier.vat_number
    if (newSupplier.address_line1) payload.address_line1 = newSupplier.address_line1
    if (newSupplier.bankgiro) payload.bankgiro = newSupplier.bankgiro
    if (newSupplier.plusgiro) payload.plusgiro = newSupplier.plusgiro
    if (newSupplier.default_expense_account) payload.default_expense_account = newSupplier.default_expense_account

    const res = await fetch('/api/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const result = await res.json()

    if (!res.ok) {
      toast({ title: t('create_supplier_failed_title'), description: getErrorMessage(result, { context: 'supplier' }), variant: 'destructive' })
    } else {
      const created = result.data as Supplier
      setSuppliers((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)))
      setPendingSupplierSelect(created.id)
      setHasMatchedSupplier(true)
      setShowNewSupplier(false)
      setNewSupplier(EMPTY_NEW_SUPPLIER)
      toast({ title: t('supplier_created_title'), description: created.name })
    }

    setIsCreatingSupplier(false)
  }

  function buildPayload(data: FormData) {
    const vatTreatment = inferVatTreatment(data.items, data.reverse_charge)
    // When paid privately, due_date is irrelevant — but the API still requires
    // a YYYY-MM-DD value. Default to invoice_date so the field passes validation.
    const dueDate = data.paid_with_private_funds
      ? data.invoice_date
      : data.due_date
    return {
      supplier_id: data.supplier_id,
      supplier_invoice_number: data.supplier_invoice_number,
      invoice_date: data.invoice_date,
      due_date: dueDate,
      delivery_date: data.delivery_date || undefined,
      currency: data.currency,
      exchange_rate: data.exchange_rate ? Number(data.exchange_rate) : undefined,
      exchange_rate_source: data.currency === 'SEK' ? undefined : fxStatus === 'verified' ? 'riksbanken' : 'manual',
      exchange_rate_date: data.currency === 'SEK' ? undefined : fxStatus === 'verified' ? observedDate : data.invoice_date,
      vat_treatment: vatTreatment,
      reverse_charge: data.reverse_charge,
      payment_reference: data.paid_with_private_funds ? undefined : data.payment_reference || undefined,
      representation_persons: hasMeal ? Number(data.representation_persons) : undefined,
      notes: hasMeal ? [
        data.notes, `Representation ${data.representation_date}`,
        `Deltagare: ${data.representation_participants.trim()}`,
        `Syfte och samband med verksamheten: ${data.representation_context.trim()}`,
      ].filter(Boolean).join('\n') : data.notes || undefined,
      paid_with_private_funds: data.paid_with_private_funds,
      items: data.items.map((item) => ({
        description: item.description,
        amount: item.amount,
        account_number: item.account_number,
        ...(item.accrual_balance_account && {
          accrual_balance_account: item.accrual_balance_account,
          accrual_period_start: item.accrual_period_start,
          accrual_period_end: item.accrual_period_end,
        }),
        // Reverse charge: the supplier charges no VAT, so the line rate is 0 and
        // the self-assessed rate travels on reverse_charge_rate (25% default).
        vat_rate: data.reverse_charge ? 0 : item.vat_rate,
        reverse_charge_rate: data.reverse_charge ? (item.reverse_charge_rate ?? 0.25) : undefined,
      })),
    }
  }

  // Persist user edits back into the inbox item's extracted_data so the
  // inbox stays in sync with what was actually booked. Best-effort: a
  // failed PATCH never blocks the registration.
  async function patchInboxFieldsIfChanged(data: FormData) {
    if (!inboxItemId || !originalExtracted) return
    const supplierField: Record<string, unknown> = {}
    const invoiceField: Record<string, unknown> = {}

    if (originalExtracted.invoice?.invoiceNumber !== data.supplier_invoice_number) {
      invoiceField.invoiceNumber = data.supplier_invoice_number || null
    }
    if (originalExtracted.invoice?.invoiceDate !== data.invoice_date) {
      invoiceField.invoiceDate = data.invoice_date || null
    }
    if (originalExtracted.invoice?.dueDate !== data.due_date) {
      invoiceField.dueDate = data.due_date || null
    }
    if ((originalExtracted.invoice?.paymentReference || null) !== (data.payment_reference || null)) {
      invoiceField.paymentReference = data.payment_reference || null
    }
    if (originalExtracted.invoice?.currency !== data.currency) {
      invoiceField.currency = data.currency
    }

    if (Object.keys(supplierField).length === 0 && Object.keys(invoiceField).length === 0) return

    try {
      await fetch(`/api/extensions/ext/invoice-inbox/items/${inboxItemId}/fields`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(Object.keys(supplierField).length ? { supplier: supplierField } : {}),
          ...(Object.keys(invoiceField).length ? { invoice: invoiceField } : {}),
        }),
      })
    } catch {
      // Best-effort sync; don't block registration on this.
    }
  }

  // Single submit endpoint chooser — convert when we came from inbox, plain
  // POST otherwise. Both endpoints validate the same CreateSupplierInvoiceSchema
  // and return the same canonical error envelope ({ error: { code, message,
  // details } }) — including the recoverable duplicate-number 409.
  async function postCreate(data: FormData): Promise<{
    ok: boolean
    status: number
    result: CreateResult
  }> {
    const url = inboxItemId
      ? `/api/extensions/ext/invoice-inbox/items/${inboxItemId}/convert`
      : '/api/supplier-invoices'

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildPayload(data)),
    })
    const result: CreateResult = await res.json()
    return { ok: res.ok, status: res.status, result }
  }

  // The toast queue shows one message. Keep any booking warnings in the
  // same notification as the registration outcome.
  function withWarnings(result: CreateResult, description: string) {
    return [description, ...(result.warnings ?? []).map(w => w.message)].join(' ')
  }

  function onSubmit(data: FormData) {
    if (blocked || isSubmitting) return
    if (data.currency !== 'SEK' && (!(Number(data.exchange_rate) > 0) || !Number.isFinite(Number(data.exchange_rate)) ||
      (fxStatus !== 'verified' && fxStatus !== 'manual'))) {
      toast({ title: 'Ange en giltig valutakurs för fakturadagen.', variant: 'destructive' })
      return
    }
    // Hard block: under faktureringsmetoden (and for privately-paid kvitton) a
    // verifikation is posted at registration, and BFL 5 kap kräver att
    // verifikationsnumret ligger i en obruten serie inom ett räkenskapsår. No
    // räkenskapsår for the invoice date → no compliant voucher can exist, so we
    // refuse rather than register an unbooked invoice. Kontantmetoden books at
    // payment, so it is intentionally not blocked here (see showNoPeriodWarning).
    if (showNoPeriodWarning) {
      toast({
        title: t('warning_title'),
        description: t('no_period_warning', { date: data.invoice_date }),
        variant: 'destructive',
      })
      return
    }
    if (!data.supplier_id) {
      toast({ title: t('supplier_missing_title'), description: t('supplier_missing_description'), variant: 'destructive' })
      return
    }
    if (!data.supplier_invoice_number) {
      toast({ title: t('invoice_number_missing_title'), description: t('invoice_number_missing_description'), variant: 'destructive' })
      return
    }
    if (data.items.some((item) => !item.account_number)) {
      toast({ title: t('account_missing_title'), description: t('account_missing_description'), variant: 'destructive' })
      return
    }

    if (!data.paid_with_private_funds && submitModeRef.current === 'register_and_match') {
      // Open the bank-transaction picker; actual create happens on pick.
      // For AB the review dialog is shown after a transaction is picked.
      setPendingData(data)
      setShowBankPicker(true)
      return
    }

    // Privately-paid skips the AB review dialog — the toggle itself is the
    // explicit user intent, and the resulting verifikat is just expense + VAT
    // against the owner account (2893/2018). Same path for EF.
    if (isEF || data.paid_with_private_funds) {
      setPendingData(data)
      handleDirectSubmit(data)
    } else {
      setPendingData(data)
      setShowReview(true)
    }
  }

  // EF: create + auto-approve, no review dialog. Privately-paid invoices land
  // here too and skip auto-approve since they're already in status='paid'.
  async function handleDirectSubmit(data: FormData) {
    setIsSubmitting(true)
    await patchInboxFieldsIfChanged(data)
    const { ok, status, result } = await postCreate(data)

    if (!ok) {
      // EF/direct path also hits the duplicate-number 409 (e.g. converting an
      // inbox receipt whose number was already registered) — offer recovery
      // instead of a dead-end toast.
      if (!tryHandleDuplicateConflict(status, result)) {
        handleCreateError(status, result)
      }
      setIsSubmitting(false)
      return
    }
    if (!result.data) {
      setIsSubmitting(false)
      return
    }

    // Clear dirty state so useUnsavedChanges doesn't fire the
    // beforeunload prompt while we navigate away on a successful submit.
    reset(data)

    if (data.paid_with_private_funds) {
      toast({
        title: t('expense_registered_title'),
        description: withWarnings(result, t('arrival_number_label', { number: result.data.arrival_number })),
      })
      router.push(afterCreate())
      setIsSubmitting(false)
      return
    }

    // Auto-approve for EF
    const approveRes = await fetch(`/api/supplier-invoices/${result.data.id}/approve`, { method: 'POST' })
    if (!approveRes.ok) {
      toast({
        title: t('warning_title'),
        description: withWarnings(result, t('auto_approve_failed_description')),
        variant: 'destructive',
      })
      router.push(afterCreate(result.data.id))
    } else {
      toast({ title: t('invoice_registered_title'), description: withWarnings(result, t('arrival_number_label', { number: result.data.arrival_number })) })
      router.push(afterCreate())
    }
    setIsSubmitting(false)
  }

  // AB: create after review dialog. If a bank transaction was picked first
  // (register-and-match flow), also match the new invoice to it.
  async function handleConfirm() {
    if (!pendingData) return
    setIsSubmitting(true)
    await patchInboxFieldsIfChanged(pendingData)
    const { ok, status, result } = await postCreate(pendingData)

    if (ok && result.data) {
      const invoiceId = result.data.id
      const arrivalNumber = result.data.arrival_number
      setShowReview(false)
      // Clear dirty state — see comment in handleDirectSubmit.
      reset(pendingData)

      if (pendingTransactionId) {
        const matchRes = await fetch(`/api/transactions/${pendingTransactionId}/match-supplier-invoice`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ supplier_invoice_id: invoiceId }),
        })
        const matchResult = await matchRes.json()
        setPendingTransactionId(null)
        submitModeRef.current = 'register'

        if (matchRes.ok) {
          toast({
            title: t('invoice_registered_and_matched_title'),
            description: withWarnings(result, t('invoice_registered_and_matched_description', { number: arrivalNumber })),
          })
        } else {
          toast({
            title: t('invoice_registered_match_failed_title'),
            description: withWarnings(result, getErrorMessage(matchResult, { context: 'supplier_invoice', statusCode: matchRes.status })),
            variant: 'destructive',
          })
        }
      } else {
        toast({ title: t('invoice_registered_title'), description: withWarnings(result, t('arrival_number_label', { number: arrivalNumber })) })
      }

      router.push(afterCreate(invoiceId))
    } else {
      // Treat duplicate-number as a recoverable conflict; everything else as a hard error.
      if (!tryHandleDuplicateConflict(status, result)) {
        handleCreateError(status, result)
      }
    }
    setIsSubmitting(false)
  }

  // Detect the recoverable duplicate-supplier-invoice-number conflict and open
  // the resolution dialog. Both the inbox `convert` route and the plain create
  // route return the same structured 409 envelope, so this works for every
  // submit path. Returns true when handled (caller should skip the error toast).
  function tryHandleDuplicateConflict(status: number, result: CreateResult): boolean {
    const err = result.error
    if (
      status !== 409 ||
      typeof err !== 'object' ||
      err === null ||
      err.code !== 'SI_CREATE_DUPLICATE_INVOICE_NUMBER'
    ) {
      return false
    }
    // Close the review dialog if it was the path that triggered the conflict;
    // a no-op for the EF/direct paths where it was never opened.
    setShowReview(false)
    setConflict({
      message: err.message || t('duplicate_default_message'),
      existing: err.details?.existing ?? null,
    })
    return true
  }

  // Shared error toast for non-conflict failures.
  function handleCreateError(status: number, result: CreateResult) {
    toast({
      title: t('register_invoice_failed_title'),
      description: getErrorMessage(result, { context: 'supplier_invoice', statusCode: status }),
      variant: 'destructive',
    })
  }

  async function handleUncreditAndRetry() {
    if (!conflict?.existing) return
    const existingId = conflict.existing.id
    const existingNumber = conflict.existing.supplier_invoice_number
    setIsResolvingConflict(true)

    const uncreditRes = await fetch(
      `/api/supplier-invoices/${existingId}/uncredit`,
      { method: 'POST' },
    )
    const uncreditResult = await uncreditRes.json()
    if (!uncreditRes.ok) {
      toast({
        title: t('uncredit_failed_title'),
        description: getErrorMessage(uncreditResult, { context: 'supplier_invoice', statusCode: uncreditRes.status }),
        variant: 'destructive',
      })
      setIsResolvingConflict(false)
      return
    }

    setConflict(null)

    if (!pendingData) {
      setIsResolvingConflict(false)
      return
    }

    const { ok, status, result } = await postCreate(pendingData)
    setIsResolvingConflict(false)

    if (ok && result.data) {
      toast({
        title: t('uncredit_and_register_success_title'),
        description: withWarnings(result, t('arrival_number_label', { number: result.data.arrival_number })),
      })
      reset(pendingData)
      router.push(afterCreate(result.data.id))
      return
    }

    toast({
      title: t('uncredit_but_register_failed_title'),
      description: t('uncredit_but_register_failed_description', {
        number: existingNumber,
        reason: getErrorMessage(result, { context: 'supplier_invoice', statusCode: status }),
      }),
      variant: 'destructive',
    })
  }

  function handlePickNewNumber() {
    setConflict(null)
    setTimeout(() => invoiceNumberInputRef.current?.focus(), 0)
  }

  // Match-on-create: register the invoice, then match the picked transaction.
  // EF goes straight through (auto-approve included). AB stores the picked
  // transaction and routes through the same review dialog as the plain
  // register flow — handleConfirm picks up the match step on confirmation.
  async function handlePickTransaction(transactionId: string) {
    if (!pendingData) return
    setShowBankPicker(false)

    if (!isEF) {
      setPendingTransactionId(transactionId)
      setShowReview(true)
      return
    }

    setIsSubmitting(true)
    await patchInboxFieldsIfChanged(pendingData)
    const { ok, status, result } = await postCreate(pendingData)

    if (!ok || !result.data) {
      if (!tryHandleDuplicateConflict(status, result)) {
        handleCreateError(status, result)
      }
      setIsSubmitting(false)
      return
    }

    const invoiceId = result.data.id
    const arrivalNumber = result.data.arrival_number

    // Auto-approve before matching, so the invoice is in the 'approved' state
    // that match-supplier-invoice expects (it accepts registered too, but
    // EF's expectation is fully-booked).
    await fetch(`/api/supplier-invoices/${invoiceId}/approve`, { method: 'POST' })

    const matchRes = await fetch(`/api/transactions/${transactionId}/match-supplier-invoice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ supplier_invoice_id: invoiceId }),
    })
    const matchResult = await matchRes.json()
    setIsSubmitting(false)
    submitModeRef.current = 'register'

    if (matchRes.ok) {
      toast({
        title: t('invoice_registered_and_matched_title'),
        description: withWarnings(result, t('invoice_registered_and_matched_description', { number: arrivalNumber })),
      })
    } else {
      toast({
        title: t('invoice_registered_match_failed_title'),
        description: withWarnings(result, getErrorMessage(matchResult, { context: 'supplier_invoice', statusCode: matchRes.status })),
        variant: 'destructive',
      })
    }
    reset(pendingData)
    router.push(afterCreate(invoiceId))
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center gap-4">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => router.push(inboxItemId ? '/e/general/invoice-inbox' : '/supplier-invoices')}
          aria-label={inboxItemId ? t('back_aria_inbox') : t('back_aria')}
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-medium tracking-tight">{t('page_title')}</h1>
        </div>
      </div>

      {requestedSupplierMissing && <p role="alert" className="text-sm text-destructive">{t('requested_supplier_missing')}</p>}
      {isLoadingInbox && (
        <Card>
          <CardContent className="py-4 flex items-center gap-3 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t('loading_inbox')}
          </CardContent>
        </Card>
      )}

      {showAISupplierHint && (
        <Card className="border-primary/30 bg-primary/[0.02]">
          <CardContent className="py-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <MessageCircle className="h-5 w-5 text-primary shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-medium">
                    {t('ai_suggested_supplier', { name: extractedData?.supplier?.name ?? '' })}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {extractedData?.supplier?.orgNumber
                      ? t('ai_org_number', { orgNumber: extractedData.supplier.orgNumber })
                      : t('ai_no_org_number')}
                    {t('ai_supplier_not_in_system')}
                  </p>
                </div>
              </div>
              <Button type="button" size="sm" onClick={openSupplierDialogPrefilled}>
                <Plus className="mr-2 h-4 w-4" />
                {t('create_and_select')}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        {/* Section 1: Faktura */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{t('section_invoice')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Eget utlägg-toggle. När den är på bokas verifikatet direkt mot
                skuld till ägare (2893/2018) istället för leverantörsskuld (2440),
                och fakturan får status "Betalad" direkt. */}
            <div className="flex items-start gap-3 p-3 rounded-md border bg-muted/30">
              <Controller
                name="paid_with_private_funds"
                control={control}
                render={({ field }) => (
                  <Checkbox
                    id="paid_with_private_funds"
                    disabled={watchedReverseCharge}
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    className="mt-0.5"
                  />
                )}
              />
              <Label htmlFor="paid_with_private_funds" className="cursor-pointer flex-1">
                <span className="text-sm font-medium">{t('paid_privately_label')}</span>
                <span className="block text-[11px] text-muted-foreground font-normal mt-0.5">
                  {watchedReverseCharge ? 'Stäng av omvänd moms för att välja privat betalning.' : isEF ? t('paid_privately_help_ef') : t('paid_privately_help_ab')}
                </span>
              </Label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="bill-supplier">{t('supplier_label')}<RequiredMark /></Label>
                <Controller
                  name="supplier_id"
                  control={control}
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onValueChange={(v) => {
                        if (v === '__new__') {
                          openSupplierDialogBlank()
                        } else {
                          field.onChange(v)
                        }
                      }}
                    >
                      <SelectTrigger ref={supplierTrigger} id="bill-supplier">
                        <SelectValue placeholder={t('supplier_placeholder')} />
                      </SelectTrigger>
                      <SelectContent>
                        {suppliers.map((s) => (
                          <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                        ))}
                        <SelectItem value="__new__" className="text-primary font-medium">
                          {t('add_new_supplier')}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="bill-supplier-invoice-number">{t('supplier_invoice_number_label')}<RequiredMark /></Label>
                  <AiFilledIndicator active={aiFlags.invoiceNumber} label="AI-fyllt" />
                </div>
                {(() => {
                  const { ref: rhfRef, ...rest } = register('supplier_invoice_number')
                  return (
                    <Input id="bill-supplier-invoice-number"
                      placeholder={t('supplier_invoice_number_placeholder')}
                      {...rest}
                      ref={(el) => {
                        rhfRef(el)
                        invoiceNumberInputRef.current = el
                      }}
                    />
                  )
                })()}
              </div>
            </div>
            <div className={cn(
              'grid grid-cols-1 gap-4',
              watchedPaidPrivately ? 'sm:grid-cols-1' : 'sm:grid-cols-3',
            )}>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="bill-invoice-date">{t('invoice_date_label')}<RequiredMark /></Label>
                  <AiFilledIndicator active={aiFlags.invoiceDate} label="AI-fyllt" />
                </div>
                <Input id="bill-invoice-date" type="date" {...register('invoice_date')} />
              </div>
              {!watchedPaidPrivately && (
                <>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="bill-due-date">{t('due_date_label')}<RequiredMark /></Label>
                      <AiFilledIndicator active={aiFlags.dueDate} label="AI-fyllt" />
                    </div>
                    <Input id="bill-due-date" type="date" {...register('due_date')} />
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="bill-payment-reference">{t('payment_reference_label')}</Label>
                      <AiFilledIndicator
                        active={aiFlags.paymentReference}
                        label="AI-fyllt"
                      />
                    </div>
                    <Input id="bill-payment-reference" placeholder={t('payment_reference_placeholder')} {...register('payment_reference')} />
                  </div>
                </>
              )}
            </div>

            {showNoPeriodWarning && (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3"
              >
                <AlertCircle className="h-5 w-5 text-destructive mt-0.5 shrink-0" />
                <div className="flex-1 text-sm text-destructive">
                  <p className="font-medium">{t('no_period_warning', { date: watchedInvoiceDate })}</p>
                  <p className="mt-0.5">{t('no_period_help')}</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Section 2: Kontering */}
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <CardTitle className="text-lg">{t('section_accounting')}</CardTitle>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full sm:w-auto"
              onClick={() =>
                append({ description: '', amount: 0, account_number: '', vat_rate: 0.25, reverse_charge_rate: 0.25 })
              }
            >
              <Plus className="mr-2 h-4 w-4" />
              {t('add_row')}
            </Button>
          </CardHeader>
          <CardContent>
            {accountsProposedFrom ? (
              <p className="mb-4 text-sm text-muted-foreground">
                {accountsProposedFrom === 'history' ? t('accounts_proposed_history') : t('accounts_proposed_default')}
              </p>
            ) : null}
            {/* Valuta & moms — kept inline with the line items because they
                drive how each row is interpreted. Hidden defaults (SEK +
                normal moms) collapse to nothing so most users don't see this. */}
            <div className="mb-5 pb-5 border-b grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="bill-currency" className="text-xs">{t('currency_label')}</Label>
                <Controller
                  name="currency"
                  control={control}
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger id="bill-currency" className="h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="SEK">SEK</SelectItem>
                        <SelectItem value="EUR">EUR</SelectItem>
                        <SelectItem value="USD">USD</SelectItem>
                        <SelectItem value="GBP">GBP</SelectItem>
                        <SelectItem value="NOK">NOK</SelectItem>
                        <SelectItem value="DKK">DKK</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
              {watchedCurrency !== 'SEK' && (
                <div className="space-y-1.5">
                  <Label htmlFor="bill-exchange-rate" className="text-xs">
                    {t('exchange_rate_label')} <span className="text-muted-foreground">{t('exchange_rate_to_sek')}</span>
                  </Label>
                  <Input id="bill-exchange-rate"
                    type="number"
                    step="any"
                    min="0"
                    required
                    inputMode="decimal"
                    placeholder={t('exchange_rate_placeholder')}
                    className="h-9 text-right tabular-nums"
                    {...register('exchange_rate', {
                      onChange: () => { userTouchedRateRef.current = true; setFxStatus('manual') },
                    })}
                  />
                  <p role="status" className="text-xs text-muted-foreground">
                    {fxStatus === 'loading' && 'Hämtar kurs från Riksbanken…'}
                    {fxStatus === 'invalid' && 'Kontrollera fakturadatum och valuta.'}
                    {fxStatus === 'manual' && `Manuell kurs för ${watchedInvoiceDate}`}
                    {fxStatus === 'verified' && `Riksbanken ${observedDate}${observedDate !== watchedInvoiceDate ? ' (senaste publicerade kurs före fakturadagen)' : ''}`}
                    {fxStatus === 'missing' && 'Publicerad kurs saknas. Ange kursen manuellt.'}
                    {fxStatus === 'unavailable' && 'Riksbankens kurs kunde inte hämtas. Ange kursen manuellt.'}
                    {['manual', 'missing', 'unavailable'].includes(fxStatus) && (
                      <button type="button" className="ml-1 underline" onClick={() => setRetryRate(n => n + 1)}>Hämta kurs på nytt</button>
                    )}
                  </p>
                </div>
              )}
              <div
                className={cn(
                  'flex items-center gap-2',
                  watchedCurrency === 'SEK' ? 'sm:col-span-2' : ''
                )}
              >
                <Controller
                  name="reverse_charge"
                  control={control}
                  render={({ field }) => (
                    <Checkbox
                      id="reverse_charge"
                      disabled={!field.value && (watchedPaidPrivately || hasMeal)}
                      checked={field.value}
                      onCheckedChange={field.onChange}
                    />
                  )}
                />
                <Label htmlFor="reverse_charge" className="text-xs cursor-pointer">
                  {t('reverse_charge_label')}
                  <span className="block text-[11px] text-muted-foreground font-normal mt-0.5">
                    {watchedPaidPrivately || hasMeal ? 'Omvänd moms kan inte kombineras med privat betalning eller representation här.' : t('reverse_charge_help')}
                  </span>
                </Label>
              </div>
            </div>

            {/* Desktop table */}
            <div className="hidden sm:block">
              <table className="w-full text-sm">
                <thead className="[&_th]:font-medium [&_th]:text-[11px] [&_th]:uppercase [&_th]:tracking-wider [&_th]:text-muted-foreground">
                  <tr className="border-b text-left">
                    <th className="pb-2 w-28">{t('col_account')}</th>
                    <th className="pb-2">{t('col_description')}</th>
                    <th className="pb-2 w-32">{t('col_amount_excl')}</th>
                    <th className="pb-2 w-36">{watchedReverseCharge ? t('col_rc_vat_rate') : t('col_vat_rate')}</th>
                    <th className="pb-2 w-24 text-right">{watchedReverseCharge ? t('col_rc_vat') : t('col_vat')}</th>
                    <th className="pb-2 w-8"></th>
                  </tr>
                </thead>
                <tbody>
                  {fields.map((field, index) => (
                    <tr key={field.id} className="border-b last:border-0 align-top">
                      <td className="py-2 pr-2">
                        <Controller
                          name={`items.${index}.account_number`}
                          control={control}
                          render={({ field: f }) => (
                            <AccountCombobox ariaLabel={`${t('col_account')}, ${t('row_label', { index: index + 1 })}`}
                              value={f.value}
                              accounts={accounts}
                              onChange={(val) => handleAccountChange(index, val)}
                            />
                          )}
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <Controller
                          name={`items.${index}.description`}
                          control={control}
                          render={({ field }) => (
                            <Input aria-label={`${t('col_description')}, ${t('row_label', { index: index + 1 })}`}
                              placeholder={t('description_placeholder')}
                              ref={field.ref}
                              value={field.value ?? ''}
                              onChange={field.onChange}
                              onBlur={field.onBlur}
                            />
                          )}
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <Controller
                          name={`items.${index}.amount`}
                          control={control}
                          render={({ field }) => (
                            <Input aria-label={`${t('col_amount_excl')}, ${t('row_label', { index: index + 1 })}`}
                              type="number"
                              step="0.01"
                              inputMode="decimal"
                              placeholder="0,00"
                              className="text-right tabular-nums"
                              value={field.value || ''}
                              onChange={(e) => field.onChange(e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)}
                            />
                          )}
                        />
                      </td>
                      <td className="py-2 pr-2">
                        {watchedReverseCharge ? (
                          <Controller
                            name={`items.${index}.reverse_charge_rate`}
                            control={control}
                            render={({ field: f }) => (
                              <RcRateSelect rowLabel={t('row_label', { index: index + 1 })} value={f.value ?? 0.25} onChange={f.onChange} />
                            )}
                          />
                        ) : (
                          <Controller
                            name={`items.${index}.vat_rate`}
                            control={control}
                            render={({ field: f }) => (
                              <VatRateCell rowLabel={t('row_label', { index: index + 1 })} value={f.value} onChange={f.onChange} />
                            )}
                          />
                        )}
                      </td>
                      <td className="py-2 pr-2 text-right tabular-nums text-muted-foreground">
                        {formatAmount(itemTotals[index]?.vatAmount ?? 0)}
                      </td>
                      <td className="py-2 pt-3">
                        {fields.length > 1 && (
                          <Button type="button" variant="ghost" size="icon" onClick={() => remove(index)} aria-label={t('remove_row_aria', { index: index + 1 })}>
                            <Trash2 className="h-4 w-4 text-muted-foreground" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="sm:hidden space-y-4">
              {fields.map((field, index) => (
                <div key={field.id} className="border rounded-lg p-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-muted-foreground">{t('row_label', { index: index + 1 })}</span>
                    {fields.length > 1 && (
                      <Button type="button" variant="ghost" size="icon" onClick={() => remove(index)} aria-label={t('remove_row_aria', { index: index + 1 })}>
                        <Trash2 className="h-4 w-4 text-muted-foreground" />
                      </Button>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs text-muted-foreground">{t('col_account')}</Label>
                    <Controller
                      name={`items.${index}.account_number`}
                      control={control}
                      render={({ field: f }) => (
                        <AccountCombobox ariaLabel={`${t('col_account')}, ${t('row_label', { index: index + 1 })}`} value={f.value} accounts={accounts} onChange={(val) => handleAccountChange(index, val)} />
                      )}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs text-muted-foreground">{t('col_description')}</Label>
                    <Controller
                      name={`items.${index}.description`}
                      control={control}
                      render={({ field }) => (
                        <Input aria-label={`${t('col_description')}, ${t('row_label', { index: index + 1 })}`}
                          placeholder={t('description_placeholder')}
                          ref={field.ref}
                          value={field.value ?? ''}
                          onChange={field.onChange}
                          onBlur={field.onBlur}
                        />
                      )}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <Label className="text-xs text-muted-foreground">{t('col_amount_excl')}</Label>
                      <Controller
                        name={`items.${index}.amount`}
                        control={control}
                        render={({ field }) => (
                          <Input aria-label={`${t('col_amount_excl')}, ${t('row_label', { index: index + 1 })}`}
                            type="number"
                            step="0.01"
                            inputMode="decimal"
                            placeholder="0,00"
                            className="text-right tabular-nums"
                            value={field.value || ''}
                            onChange={(e) => field.onChange(e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)}
                          />
                        )}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-xs text-muted-foreground">{watchedReverseCharge ? t('col_rc_vat_rate') : t('col_vat_rate')}</Label>
                      {watchedReverseCharge ? (
                        <Controller
                          name={`items.${index}.reverse_charge_rate`}
                          control={control}
                          render={({ field: f }) => (
                            <RcRateSelect rowLabel={t('row_label', { index: index + 1 })} value={f.value ?? 0.25} onChange={f.onChange} />
                          )}
                        />
                      ) : (
                        <Controller
                          name={`items.${index}.vat_rate`}
                          control={control}
                          render={({ field: f }) => (
                            <VatRateCell rowLabel={t('row_label', { index: index + 1 })} value={f.value} onChange={f.onChange} />
                          )}
                        />
                      )}
                    </div>
                  </div>
                  <div className="pt-1 border-t flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">{watchedReverseCharge ? t('col_rc_vat') : t('col_vat')}</span>
                    <span className="tabular-nums text-muted-foreground">
                      {formatAmount(itemTotals[index]?.vatAmount ?? 0)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* AI totals comparison — only when extracted */}
            {extractedData?.totals && (extractedData.totals.subtotal != null || extractedData.totals.total != null) && (
              <div className="mt-4 pt-4 border-t flex flex-wrap gap-2 text-xs">
                <span className="text-muted-foreground">{t('ai_totals_label')}</span>
                {extractedData.totals.subtotal != null && (
                  <span className="px-2 py-1 rounded bg-muted font-mono">
                    {t('ai_net', { amount: formatAmount(extractedData.totals.subtotal) })}
                  </span>
                )}
                {extractedData.totals.vatAmount != null && (
                  <span className="px-2 py-1 rounded bg-muted font-mono">
                    {t('ai_vat', { amount: formatAmount(extractedData.totals.vatAmount) })}
                  </span>
                )}
                {extractedData.totals.total != null && (
                  <span className="px-2 py-1 rounded bg-muted font-mono">
                    {t('ai_total', { amount: formatAmount(extractedData.totals.total) })}
                  </span>
                )}
              </div>
            )}

            <div className="space-y-2 py-3">
              {fields.map((field, index) => {
                const item = watchedItems[index]
                if (!item) return null
                const label = `Rad ${index + 1} · ${item.account_number} ${item.description}`
                if (!item.accrual_balance_account) {
                  if (accrualReason || !/^[4-8]\d{3}$/.test(item.account_number) || isRepresentationAccount(item.account_number)) return null
                  return (
                    <Button key={field.id} type="button" variant="outline" className="h-auto max-w-full whitespace-normal text-left"
                      onClick={() => {
                        setValue(`items.${index}.accrual_period_start`, watchedInvoiceDate, { shouldDirty: true })
                        setValue(`items.${index}.accrual_period_end`, '', { shouldDirty: true })
                        setValue(`items.${index}.accrual_balance_account`, suggestBalanceAccount('expense', item.account_number), { shouldDirty: true })
                      }}>
                      Periodisera · {label}
                    </Button>
                  )
                }
                return (
                  <div key={field.id}>
                    <p className="text-sm break-words">{label}</p>
                    <AccrualPeriodControl direction="expense" amount={roundOre(item.amount * rate)}
                      idPrefix={`accrual-expense-${index}`}
                      value={{ start: item.accrual_period_start ?? '', end: item.accrual_period_end ?? '', balanceAccount: item.accrual_balance_account }}
                      onChange={next => {
                        setValue(`items.${index}.accrual_period_start`, next.start, { shouldDirty: true })
                        setValue(`items.${index}.accrual_period_end`, next.end, { shouldDirty: true })
                        setValue(`items.${index}.accrual_balance_account`, next.balanceAccount, { shouldDirty: true })
                      }}
                      onRemove={() => {
                        setValue(`items.${index}.accrual_period_start`, '', { shouldDirty: true })
                        setValue(`items.${index}.accrual_period_end`, '', { shouldDirty: true })
                        setValue(`items.${index}.accrual_balance_account`, '', { shouldDirty: true })
                      }}
                    />
                  </div>
                )
              })}
              {accrualReason && <p className="text-sm text-muted-foreground">{accrualReason}</p>}
              {invalidAccrual && <p role="status" className="text-sm text-destructive">Kontrollera kostnadskonto, valutakurs och period på 2–120 månader eller ta bort periodiseringen.</p>}
            </div>

            {hasMeal && (
              <fieldset className="space-y-3 rounded-lg border p-4">
                <legend className="font-medium">Representation vid ett tillfälle</legend>
                <p className="text-sm">Registrera olika tillfällen separat. Momsunderlaget för en måltid är högst 300 kr per person för samtliga rader tillsammans. Måltiden är normalt inte avdragsgill vid inkomstbeskattningen. Kontrollera konto 6072.</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="representation_persons">Antal deltagare</Label>
                    <Input id="representation_persons" type="number" min={1} max={10000} required {...register('representation_persons')} />
                  </div>
                  <div>
                    <Label htmlFor="representation_date">Datum för tillfället</Label>
                    <Input id="representation_date" type="date" required {...register('representation_date')} />
                  </div>
                </div>
                {occasion && (
                  <p className="text-sm">Kontrollera kvittots momssatser. Restaurangtjänst 12 %, livsmedel {getFoodVatRate(occasion) * 100} % och sprit, vin eller starköl 25 %.</p>
                )}
                <Label htmlFor="representation_participants">Deltagare och organisation</Label>
                <Textarea id="representation_participants" required {...register('representation_participants')} />
                <Label htmlFor="representation_context">Syfte och samband med verksamheten</Label>
                <Textarea id="representation_context" required {...register('representation_context')} />
                <div role="status" className="space-y-1 text-sm">
                  {watchedReverseCharge ? <p>Stäng av omvänd moms för att kunna fortsätta.</p>
                    : !(rate > 0) ? <p>Ange valutakurs för att beräkna avdraget.</p>
                    : validCount ? (
                      <>
                        {mealWarning && <p className="font-medium">{mealWarning}</p>}
                        <p>Kostnad efter begränsning {formatCurrency(bookedCost, watchedCurrency)}</p>
                        <p>Avdragsgill moms före eventuell begränsning för blandad verksamhet {formatCurrency(deductibleVat, watchedCurrency)}</p>
                      </>
                    ) : <p>Ange antal deltagare för att beräkna momsavdraget.</p>}
                </div>
              </fieldset>
            )}

            {/* Computed totals */}
            <div className="mt-4 pt-4 border-t space-y-2">
              <div className="flex justify-between sm:justify-end sm:gap-8">
                <span className="text-muted-foreground">{t('net_excl_vat')}</span>
                <span className="font-mono sm:w-32 text-right">{formatCurrency(subtotal, watchedCurrency)}</span>
              </div>
              <div className="flex justify-between sm:justify-end sm:gap-8">
                <span className="text-muted-foreground">
                  {watchedReverseCharge ? t('vat_reverse_charge') : t('vat_label_short')}
                </span>
                <span className="font-mono sm:w-32 text-right">{formatCurrency(totalVat, watchedCurrency)}</span>
              </div>
              <div className="flex justify-between sm:justify-end sm:gap-8 font-bold text-lg">
                <span>{t('total_label')}</span>
                <span className="font-mono sm:w-32 text-right">{formatCurrency(total, watchedCurrency)}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Section 3: Övrigt (collapsible) */}
        <Card>
          <CardHeader
            className="cursor-pointer hover:bg-muted/30 transition-colors"
            onClick={() => setAdvancedOpen(!advancedOpen)}
          >
            <div className="flex items-center justify-between">
              <CardTitle className="text-lg">{t('section_other')}</CardTitle>
              <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${advancedOpen ? 'rotate-180' : ''}`} />
            </div>
          </CardHeader>
          {advancedOpen && (
            <CardContent className="space-y-4 pt-0">
              <div className="space-y-2">
                <Label htmlFor="bill-delivery-date">{t('delivery_date_label')}</Label>
                <Input id="bill-delivery-date" type="date" {...register('delivery_date')} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="bill-notes">{t('notes_label')}</Label>
                <Textarea id="bill-notes" placeholder={t('notes_placeholder')} {...register('notes')} />
              </div>
            </CardContent>
          )}
        </Card>

        <p role="status" className="rounded-md border p-3 text-sm">
          {!entityType ? 'Företagsformen behöver läsas in innan du kan bokföra. Ladda om sidan om det dröjer.'
            : watchedPaidPrivately
              ? `Privat betalt av ägaren. Motkonto ${isEF ? '2018 (egen insättning)' : '2893 (skuld till ägaren)'}. Kvar att betala till leverantören 0 kr.`
              : accountingMethod === 'accrual'
                ? 'Företaget betalar. Leverantörsskulden bokförs på 2440.'
                : 'Företaget betalar. Köpet bokförs när betalningen registreras.'}
        </p>

        {/* Submit */}
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 sm:gap-4">
          <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => router.push(inboxItemId ? '/e/general/invoice-inbox' : '/supplier-invoices')}>
            {t('cancel')}
          </Button>
          {!watchedPaidPrivately && (
            <Button
              type="submit"
              variant="outline"
              className="w-full sm:w-auto"
              disabled={blocked || isSubmitting || !canWrite || showNoPeriodWarning}
              onClick={() => { submitModeRef.current = 'register_and_match' }}
              title={!canWrite ? t('viewer_disabled_tooltip') : undefined}
            >
              <Link2 className="mr-2 h-4 w-4" />
              {t('register_and_mark_paid')}
            </Button>
          )}
          <Button
            type="submit"
            disabled={blocked || isSubmitting || !canWrite || showNoPeriodWarning}
            className="w-full sm:w-auto"
            onClick={() => { submitModeRef.current = 'register' }}
            title={!canWrite ? t('viewer_disabled_tooltip') : undefined}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {t('registering')}
              </>
            ) : !canWrite ? (
              <>
                <Lock className="mr-2 h-4 w-4" />
                {watchedPaidPrivately ? t('register_expense') : isEF ? t('register_invoice') : t('review_and_register')}
              </>
            ) : watchedPaidPrivately ? (
              t('register_expense')
            ) : isEF ? (
              t('register_invoice')
            ) : (
              t('review_and_register')
            )}
          </Button>
        </div>
      </form>

      {/* Review dialog (AB only — also shown after a bank transaction is picked
          in the register-and-match flow). */}
      {pendingData && !isEF && showReview && (() => {
        const selectedSupplier = suppliers.find((s) => s.id === pendingData.supplier_id)
        if (!selectedSupplier) return null
        return (
          <ConfirmationDialog
            open={showReview}
            onOpenChange={setShowReview}
            onConfirm={handleConfirm}
            isSubmitting={isSubmitting}
            title={t('review_dialog_title')}
            warningText={t('review_dialog_warning')}
            confirmLabel={t('review_dialog_confirm')}
          >
            {hasMeal && (
              <p className="text-sm">
                Representation {pendingData.representation_date}, {pendingData.representation_persons} deltagare. {mealWarning}
              </p>
            )}
            {pendingData.items.map((item, index) => item.accrual_balance_account && (
              <p key={index} className="text-sm">Rad {index + 1} periodiseras {item.accrual_period_start} – {item.accrual_period_end} från {item.accrual_balance_account} till {item.account_number}.</p>
            ))}
            <SupplierInvoiceReviewContent
              supplier={selectedSupplier}
              invoiceNumber={pendingData.supplier_invoice_number}
              invoiceDate={pendingData.invoice_date}
              dueDate={pendingData.due_date}
              deliveryDate={pendingData.delivery_date || undefined}
              currency={pendingData.currency}
              exchangeRate={pendingData.exchange_rate || undefined}
              reverseCharge={pendingData.reverse_charge}
              paymentReference={pendingData.payment_reference || undefined}
              items={hasMeal ? allocation.items.map(item => ({ ...item, amount: item.line_total })) : pendingData.items}
              subtotal={bookedCost}
              totalVat={deductibleVat}
              total={total}
            />
          </ConfirmationDialog>
        )
      })()}

      {/* Bank transaction picker for "Registrera & markera som betald" */}
      <BankTransactionPicker
        open={showBankPicker}
        onOpenChange={(open) => {
          setShowBankPicker(open)
          if (!open) {
            submitModeRef.current = 'register'
            setPendingTransactionId(null)
          }
        }}
        targetAmount={total}
        targetCurrency={watchedCurrency}
        onPick={handlePickTransaction}
      />

      {/* New supplier dialog */}
      <Dialog open={showNewSupplier} onOpenChange={setShowNewSupplier}>
        <DialogContent className="sm:max-w-md" onCloseAutoFocus={event => {
          // A select option is unmounted as the dialog opens. The prefilled
          // entry point can also disappear after successful creation.
          event.preventDefault()
          const target = supplierOpener.current?.isConnected ? supplierOpener.current : supplierTrigger.current
          target?.focus()
        }}>
          <DialogHeader>
            <DialogTitle>{t('new_supplier_dialog_title')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="bill-new-supplier-name">{t('new_supplier_name_label')}<RequiredMark /></Label>
              <Input id="bill-new-supplier-name"
                placeholder={t('new_supplier_name_placeholder')}
                value={newSupplier.name}
                onChange={(e) => setNewSupplier((p) => ({ ...p, name: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="bill-new-supplier-type">{t('new_supplier_type_label')}</Label>
              <Select
                value={newSupplier.supplier_type}
                onValueChange={(v) => setNewSupplier((p) => ({ ...p, supplier_type: v }))}
              >
                <SelectTrigger id="bill-new-supplier-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="swedish_business">{t('supplier_type_swedish')}</SelectItem>
                  <SelectItem value="eu_business">{t('supplier_type_eu')}</SelectItem>
                  <SelectItem value="non_eu_business">{t('supplier_type_non_eu')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="bill-new-supplier-org-number">{t('new_supplier_org_number_label')}</Label>
                <Input id="bill-new-supplier-org-number"
                  placeholder="XXXXXX-XXXX"
                  value={newSupplier.org_number}
                  onChange={(e) => setNewSupplier((p) => ({ ...p, org_number: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="bill-new-supplier-vat-number">{t('new_supplier_vat_number_label')}</Label>
                <Input id="bill-new-supplier-vat-number"
                  placeholder="SE..."
                  value={newSupplier.vat_number}
                  onChange={(e) => setNewSupplier((p) => ({ ...p, vat_number: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="bill-new-supplier-address">{t('new_supplier_address_label')}</Label>
              <Input id="bill-new-supplier-address"
                placeholder={t('new_supplier_address_placeholder')}
                value={newSupplier.address_line1}
                onChange={(e) => setNewSupplier((p) => ({ ...p, address_line1: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="bill-new-supplier-bankgiro">{t('new_supplier_bankgiro_label')}</Label>
                <Input id="bill-new-supplier-bankgiro"
                  placeholder="XXX-XXXX"
                  value={newSupplier.bankgiro}
                  onChange={(e) => setNewSupplier((p) => ({ ...p, bankgiro: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="bill-new-supplier-plusgiro">{t('new_supplier_plusgiro_label')}</Label>
                <Input id="bill-new-supplier-plusgiro"
                  placeholder="XXXXXX-X"
                  value={newSupplier.plusgiro}
                  onChange={(e) => setNewSupplier((p) => ({ ...p, plusgiro: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="bill-new-supplier-default-account">{t('new_supplier_default_account_label')}</Label>
              <Input id="bill-new-supplier-default-account"
                placeholder={t('new_supplier_default_account_placeholder')}
                value={newSupplier.default_expense_account}
                onChange={(e) => setNewSupplier((p) => ({ ...p, default_expense_account: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowNewSupplier(false)}>
              {t('cancel')}
            </Button>
            <Button onClick={handleCreateSupplier} disabled={isCreatingSupplier}>
              {isCreatingSupplier ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {t('creating')}
                </>
              ) : (
                t('create_supplier_button')
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Duplicate-number conflict dialog */}
      <Dialog open={!!conflict} onOpenChange={(open) => !open && setConflict(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-destructive" />
              {t('duplicate_dialog_title')}
            </DialogTitle>
            <DialogDescription>{conflict?.message}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            {conflict?.existing && (
              <Button
                variant="outline"
                onClick={() => router.push(`/supplier-invoices/${conflict.existing!.id}`)}
                disabled={isResolvingConflict}
              >
                {t('show_existing_invoice')}
              </Button>
            )}
            {conflict?.existing?.status === 'credited' && (
              <Button onClick={handleUncreditAndRetry} disabled={isResolvingConflict}>
                {isResolvingConflict ? t('processing') : t('uncredit_and_retry')}
              </Button>
            )}
            <Button variant="ghost" onClick={handlePickNewNumber} disabled={isResolvingConflict}>
              {t('use_different_number')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
