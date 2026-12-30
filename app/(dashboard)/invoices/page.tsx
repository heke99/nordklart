'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { invoiceTab, sumReceivablesSek } from '@/lib/invoices/outstanding'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { useTranslations } from 'next-intl'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger, useListTabs } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PageHeader } from '@/components/ui/page-header'
import {
  DataList,
  DataListRow,
  DataListPrimary,
  DataListMeta,
  DataListMetaSeparator,
  DataListEmpty,
} from '@/components/ui/data-list'
import { useToast } from '@/components/ui/use-toast'
import { formatCurrency, formatDate } from '@/lib/utils'
import { cn } from '@/lib/utils'
import { invoiceDisplayNumber } from '@/lib/invoices/display'
import { getDisplayTotal } from '@/lib/invoices/rounding'
import { Plus, Search, Receipt, Lock, Repeat } from 'lucide-react'
import { EmptyInvoices } from '@/components/ui/empty-state'
import { useCompany } from '@/contexts/CompanyContext'
import { useCanWrite } from '@/lib/hooks/use-can-write'
import type { Invoice, InvoiceStatus } from '@/types'

type InvoiceStatusVariant = 'default' | 'secondary' | 'success' | 'warning' | 'destructive'

const STATUS_CONFIG: Record<InvoiceStatus, { labelKey: string; variant: InvoiceStatusVariant }> = {
  financing_pending: { labelKey: 'status_financing_pending', variant: 'warning' },
  assigned: { labelKey: 'status_assigned', variant: 'secondary' },
  pledged: { labelKey: 'status_pledged', variant: 'secondary' },
  draft: { labelKey: 'status_draft', variant: 'secondary' },
  sent: { labelKey: 'status_sent', variant: 'default' },
  paid: { labelKey: 'status_paid', variant: 'success' },
  partially_paid: { labelKey: 'status_partially_paid', variant: 'warning' },
  overdue: { labelKey: 'status_overdue', variant: 'destructive' },
  cancelled: { labelKey: 'status_cancelled', variant: 'secondary' },
  credited: { labelKey: 'status_credited', variant: 'secondary' },
  disputed: { labelKey: 'status_disputed', variant: 'warning' },
  collection_ready: { labelKey: 'status_collection_ready', variant: 'destructive' },
  written_off: { labelKey: 'status_written_off', variant: 'secondary' },
}

function useRelativeTimeLabel() {
  const t = useTranslations('invoices')
  return function getRelativeTimeLabel(dueDateStr: string, status: InvoiceStatus): { text: string; color: string } | null {
    if (['financing_pending', 'assigned', 'pledged'].includes(status) || status === 'paid' || status === 'cancelled' || status === 'credited' || status === 'draft' || status === 'written_off') return null

    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const dueDate = new Date(dueDateStr)
    dueDate.setHours(0, 0, 0, 0)
    const diffDays = Math.round((dueDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))

    if (diffDays < 0) {
      return { text: t('due_days_overdue', { days: Math.abs(diffDays) }), color: 'text-destructive' }
    } else if (diffDays === 0) {
      return { text: t('due_today'), color: 'text-warning-foreground' }
    } else if (diffDays <= 3) {
      return { text: t('due_days_left', { days: diffDays }), color: 'text-warning-foreground' }
    } else if (diffDays <= 7) {
      return { text: t('due_days_left', { days: diffDays }), color: 'text-muted-foreground' }
    }
    return null
  }
}

export default function InvoicesPage() {
  const { company } = useCompany()
  const { canWrite } = useCanWrite()
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [oreRounding, setOreRounding] = useState<boolean>(true)
  const [isLoading, setIsLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const router = useRouter()
  const search = useSearchParams()
  const activeTab = invoiceTab(search.get('status'))
  const listTabs = useListTabs(activeTab)
  function setActiveTab(next: string) {
    const query = new URLSearchParams(search.toString())
    if (next === 'all') query.delete('status')
    else query.set('status', next)
    router.push(query.size ? `/invoices?${query}` : '/invoices', { scroll: false })
  }
  const { toast } = useToast()
  const supabase = createClient()
  const t = useTranslations('invoices')
  const getRelativeTimeLabel = useRelativeTimeLabel()

  async function fetchInvoices(signal: AbortSignal) {
    if (!company) return
    setIsLoading(true)
    const [invoicesResult, settingsResult] = await Promise.all([
      fetchAllRows<Invoice>(({ from, to }) => supabase
        .from('invoices')
        .select('*, customer:customers(name)')
        .eq('company_id', company.id)
        .order('invoice_date', { ascending: false }).order('id').range(from, to).abortSignal(signal))
        .then(data => ({ data, error: null })).catch(error => ({ data: [], error })),
      supabase
        .from('company_settings')
        .select('ore_rounding')
        .eq('company_id', company.id)
        .maybeSingle(),
    ])

    if (signal.aborted) return
    if (invoicesResult.error) {
      setInvoices([])
      toast({
        title: t('load_failed_title'),
        description: t('load_failed_description'),
        variant: 'destructive',
      })
    } else {
      setInvoices(invoicesResult.data || [])
    }
    setOreRounding(settingsResult.data?.ore_rounding ?? true)
    setIsLoading(false)
  }

  useEffect(() => {
    // Defer to the next macrotask so the synchronous setState inside
    // fetchInvoices does not run directly within the effect body.
    const controller = new AbortController()
    const timer = setTimeout(() => {
      fetchInvoices(controller.signal)
    }, 0)
    return () => { controller.abort(); clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company?.id])

  const filteredInvoices = invoices.filter((invoice) => {
    const matchesSearch =
      (invoice.invoice_number ?? '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (invoice.external_invoice_number ?? '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (invoice.customer as { name: string })?.name?.toLowerCase().includes(searchTerm.toLowerCase())

    const isCreditNote = !!invoice.credited_invoice_id
    const docType = (invoice as Invoice & { document_type?: string }).document_type || 'invoice'
    const matchesTab =
      (activeTab === 'all' && invoice.status !== 'cancelled') ||
      (activeTab === 'unpaid' && ['sent', 'partially_paid', 'overdue', 'disputed', 'collection_ready'].includes(invoice.status) && !isCreditNote && docType === 'invoice') ||
      (activeTab === 'credit' && isCreditNote) ||
      (activeTab === 'proforma' && docType === 'proforma' && invoice.status !== 'cancelled') ||
      (activeTab === 'delivery_note' && docType === 'delivery_note' && invoice.status !== 'cancelled') ||
      (activeTab === 'cancelled' && invoice.status === 'cancelled') ||
      (activeTab !== 'all' && activeTab !== 'proforma' && activeTab !== 'delivery_note' && activeTab !== 'cancelled' && invoice.status === activeTab)

    return matchesSearch && matchesTab
  })

  const isOutstandingReceivable = (i: Invoice) =>
    ['sent', 'partially_paid', 'overdue', 'disputed', 'collection_ready'].includes(i.status)
    && !i.credited_invoice_id && ((i as Invoice & { document_type?: string }).document_type ?? 'invoice') === 'invoice'
  const outstanding = invoices.filter(isOutstandingReceivable)
  const stats = {
    unpaid: outstanding.length,
    unpaidAmount: sumReceivablesSek(outstanding, { ore_rounding: oreRounding }),
    overdue: outstanding.filter(i => ['overdue', 'collection_ready'].includes(i.status)).length,
  }

  return (
    <div className="space-y-8">
      <PageHeader
        title={t('title')}
        action={
          <div className="flex gap-2">
            <Button asChild variant="secondary">
              <Link href="/invoices/recurring">
                <Repeat className="mr-2 h-4 w-4" />
                {t('recurring')}
              </Link>
            </Button>
            {canWrite ? (
              <Button asChild>
                <Link href="/invoices/new">
                  <Plus className="mr-2 h-4 w-4" />
                  {t('new_invoice')}
                </Link>
              </Button>
            ) : (
              <Button
                disabled
                title={t('viewer_disabled_tooltip')}
              >
                <Lock className="mr-2 h-4 w-4" />
                {t('new_invoice')}
              </Button>
            )}
          </div>
        }
      />

      {/* Inline summary */}
      {!isLoading && invoices.length > 0 && (
        <p className="text-sm text-muted-foreground tabular-nums">
          {invoices.length === 1 ? t('summary_one', { count: invoices.length }) : t('summary_other', { count: invoices.length })}
          {stats.unpaid > 0 && (
            <>
              {' · '}
              <span className="text-foreground">{t('summary_unpaid', { count: stats.unpaid })}</span>
              {' · '}
              {stats.unpaidAmount === null ? t('missing_exchange_rate') : t('summary_to_collect', { amount: formatCurrency(stats.unpaidAmount) })}
              {stats.overdue > 0 && (
                <>
                  {' · '}
                  <span className="text-destructive">{t('summary_overdue', { count: stats.overdue })}</span>
                </>
              )}
            </>
          )}
        </p>
      )}

      {/* Search and tabs */}
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            aria-label={t('search_placeholder')}
            placeholder={t('search_placeholder')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-10"
          />
        </div>
        {/* Mobile: dropdown select */}
        <Select value={activeTab} onValueChange={setActiveTab}>
          <SelectTrigger aria-label="Filtrera fakturor" className="sm:hidden w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('tab_all')}</SelectItem>
            <SelectItem value="unpaid">{t('tab_unpaid')}</SelectItem>
            <SelectItem value="paid">{t('tab_paid')}</SelectItem>
            <SelectItem value="draft">{t('tab_draft')}</SelectItem>
            <SelectItem value="proforma">{t('tab_proforma')}</SelectItem>
            <SelectItem value="delivery_note">{t('tab_delivery_note')}</SelectItem>
            <SelectItem value="credit">{t('tab_credit')}</SelectItem>
            <SelectItem value="cancelled">{t('tab_cancelled')}</SelectItem>
          </SelectContent>
        </Select>
        {/* Desktop: tab bar */}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="hidden sm:block">
          <TabsList aria-label="Filtrera fakturor">
            <TabsTrigger {...listTabs.trigger('all')}>{t('tab_all')}</TabsTrigger>
            <TabsTrigger {...listTabs.trigger('unpaid')}>{t('tab_unpaid')}</TabsTrigger>
            <TabsTrigger {...listTabs.trigger('paid')}>{t('tab_paid')}</TabsTrigger>
            <TabsTrigger {...listTabs.trigger('draft')}>{t('tab_draft')}</TabsTrigger>
            <TabsTrigger {...listTabs.trigger('proforma')}>{t('tab_proforma')}</TabsTrigger>
            <TabsTrigger {...listTabs.trigger('delivery_note')}>{t('tab_delivery_note')}</TabsTrigger>
            <TabsTrigger {...listTabs.trigger('credit')}>{t('tab_credit')}</TabsTrigger>
            <TabsTrigger {...listTabs.trigger('cancelled')}>{t('tab_cancelled')}</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <DataList {...listTabs.panel}>
        {isLoading ? (
          [1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-3 animate-pulse">
              <div className="flex-1 space-y-2">
                <div className="h-4 w-32 rounded bg-muted" />
                <div className="h-3 w-48 rounded bg-muted" />
              </div>
              <div className="h-5 w-24 rounded bg-muted" />
            </div>
          ))
        ) : filteredInvoices.length === 0 ? (
          searchTerm ? (
            <DataListEmpty
              icon={<Receipt className="h-6 w-6" />}
              title={t('no_search_results_title')}
              description={t('no_search_results_description', { term: searchTerm })}
            />
          ) : invoices.length === 0 ? (
            <EmptyInvoices />
          ) : (
            <DataListEmpty
              icon={<Receipt className="h-6 w-6" />}
              title={t('no_category_title')}
              description={t('no_category_description')}
            />
          )
        ) : (
          filteredInvoices.map((invoice) => {
            const status = STATUS_CONFIG[invoice.status]
            const isCreditNote = !!invoice.credited_invoice_id
            const docType = (invoice as Invoice & { document_type?: string }).document_type || 'invoice'
            const isProforma = docType === 'proforma'
            const isDeliveryNote = docType === 'delivery_note'
            // A draft that already has a number is issued-but-unsent ("Granska &
            // skapa" done, "Skicka" pending) — distinct from a true unnumbered
            // draft. Show "Ej skickad" so the two don't look alike. Display-only.
            const isUnsentInvoice =
              invoice.status === 'draft' &&
              !!invoice.invoice_number &&
              !isProforma &&
              !isDeliveryNote &&
              !isCreditNote &&
              !invoice.is_self_billed
            const statusLabelKey = isUnsentInvoice ? 'status_unsent' : status.labelKey
            const statusVariant: InvoiceStatusVariant | 'outline' = isUnsentInvoice ? 'outline' : status.variant
            const relativeTime = invoice.due_date ? getRelativeTimeLabel(invoice.due_date, invoice.status) : null
            const displayedTotal = getDisplayTotal(
              { total: Number(invoice.total), currency: invoice.currency, ore_rounding: invoice.ore_rounding },
              { ore_rounding: oreRounding },
            ).displayed
            return (
              <Link key={invoice.id} href={`/invoices/${invoice.id}`} className="block focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                <DataListRow
                  trailing={
                    <div className="text-right">
                      <p
                        className={cn(
                          'font-medium tabular-nums leading-none',
                          isCreditNote && 'text-destructive'
                        )}
                      >
                        {formatCurrency(displayedTotal, invoice.currency)}
                      </p>
                      {invoice.currency !== 'SEK' && invoice.total_sek && (
                        <p
                          className={cn(
                            'mt-1 text-[11px] tabular-nums',
                            isCreditNote ? 'text-destructive/70' : 'text-muted-foreground'
                          )}
                        >
                          {formatCurrency(Number(invoice.total_sek))}
                        </p>
                      )}
                    </div>
                  }
                >
                  <DataListPrimary className={cn(!invoice.invoice_number && !invoice.external_invoice_number && 'italic text-muted-foreground')}>
                    {invoice.is_self_billed ? invoiceDisplayNumber(invoice) : (invoice.invoice_number ?? '—')}{' '}
                    <span className="font-normal text-muted-foreground">
                      · {(invoice.customer as { name: string })?.name}
                    </span>
                  </DataListPrimary>
                  <DataListMeta>
                    <span className="tabular-nums">{formatDate(invoice.invoice_date)}</span>
                    <DataListMetaSeparator />
                    <Badge
                      variant={statusVariant as 'default' | 'secondary' | 'destructive' | 'outline'}
                      className="h-4 px-1.5 py-0 text-[10px]"
                    >
                      {t(statusLabelKey)}
                    </Badge>
                    {isCreditNote && (
                      <>
                        <DataListMetaSeparator />
                        <Badge variant="destructive" className="h-4 px-1.5 py-0 text-[10px]">
                          {t('badge_credit')}
                        </Badge>
                      </>
                    )}
                    {isProforma && (
                      <>
                        <DataListMetaSeparator />
                        <Badge variant="outline" className="h-4 px-1.5 py-0 text-[10px]">
                          {t('badge_proforma')}
                        </Badge>
                      </>
                    )}
                    {isDeliveryNote && (
                      <>
                        <DataListMetaSeparator />
                        <Badge variant="outline" className="h-4 px-1.5 py-0 text-[10px]">
                          {t('badge_delivery_note')}
                        </Badge>
                      </>
                    )}
                    {invoice.is_self_billed && (
                      <>
                        <DataListMetaSeparator />
                        <Badge variant="outline" className="h-4 px-1.5 py-0 text-[10px]">
                          {t('badge_self_billed')}
                        </Badge>
                      </>
                    )}
                    {relativeTime && (
                      <>
                        <DataListMetaSeparator />
                        <span className={cn('font-medium', relativeTime.color)}>
                          {relativeTime.text}
                        </span>
                      </>
                    )}
                  </DataListMeta>
                </DataListRow>
              </Link>
            )
          })
        )}
      </DataList>
    </div>
  )
}
