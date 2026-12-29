'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Skeleton } from "@/components/ui/skeleton"
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DataList, DataListEmpty } from '@/components/ui/data-list'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Plus, FileInput, Lock, FileDown } from 'lucide-react'
import Link from 'next/link'
import { PageHeader } from '@/components/ui/page-header'
import { useToast } from '@/components/ui/use-toast'
import { useCanWrite } from '@/lib/hooks/use-can-write'
import { isPayableInSek } from '@/lib/payments/selection'
import { stockholmToday } from '@/lib/dates/stockholm'
import { roundOre } from '@/lib/money'
import { formatDate } from '@/lib/utils'
import type { SupplierInvoice } from '@/types'

function formatAmount(amount: number): string {
  return amount.toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const STATUS_VARIANTS: Record<string, 'default' | 'secondary' | 'success' | 'warning' | 'destructive'> = {
  registered: 'secondary',
  approved: 'default',
  paid: 'success',
  partially_paid: 'warning',
  overdue: 'destructive',
  disputed: 'warning',
  credited: 'secondary',
  reversed: 'secondary',
}

const STATUS_LABEL_KEYS: Record<string, string> = {
  registered: 'status_registered',
  approved: 'status_approved',
  paid: 'status_paid',
  partially_paid: 'status_partially_paid',
  overdue: 'status_overdue',
  disputed: 'status_disputed',
  credited: 'status_credited',
  reversed: 'status_reversed',
}

export default function SupplierInvoicesPage() {
  const t = useTranslations('supplier_invoices')
  const { canWrite } = useCanWrite()
  const { toast } = useToast()
  const [invoices, setInvoices] = useState<(SupplierInvoice & { supplier?: { id: string; name: string } })[]>([])
  const [listError, setListError] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const router = useRouter()
  const search = useSearchParams()
  const status = search.get('status') ?? 'all'
  const activeTab = ['registered', 'approved', 'to_pay', 'paid'].includes(status) ? status : 'all'
  const tabsRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const list = tabsRef.current
    if (!list) return
    // Keep the entire selection readable after arrow keys, taps and deep
    // links. Scroll only the strip so a status change never moves the page.
    const reveal = () => {
      const tab = list.querySelector('[aria-selected="true"]')
      if (!tab) return
      const parent = list.getBoundingClientRect()
      const rect = tab.getBoundingClientRect()
      if (rect.left < parent.left + 4) list.scrollLeft += Math.floor(rect.left - parent.left) - 4
      else if (rect.right > parent.right - 4) list.scrollLeft += Math.ceil(rect.right - parent.right) + 4
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(list)
    return () => observer.disconnect()
  }, [activeTab, listError])
  function setActiveTab(tab: string) {
    const next = new URLSearchParams(search.toString())
    if (tab === 'all') next.delete('status')
    else next.set('status', tab)
    router.push(next.size ? `/supplier-invoices?${next}` : '/supplier-invoices', { scroll: false })
  }
  const [review, setReview] = useState(false)
  const [receipt, setReceipt] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const [isGeneratingFile, setIsGeneratingFile] = useState(false)

  async function fetchInvoices() {
    setIsLoading(true)
    setListError(false)
    try {
      const res = await fetch('/api/supplier-invoices?status=all')
      const { data } = await res.json()
      if (!res.ok || !Array.isArray(data)) throw new Error()
      setInvoices(data)
    } catch {
      setInvoices([])
      setListError(true)
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    // Defer to the next macrotask so the synchronous setState inside
    // fetchInvoices does not run directly within the effect body.
    const timer = setTimeout(() => {
      fetchInvoices()
    }, 0)
    return () => clearTimeout(timer)
  }, [])

  const filteredInvoices = invoices.filter((inv) => {
    switch (activeTab) {
      case 'registered': return inv.status === 'registered'
      case 'approved': return inv.status === 'approved'
      case 'to_pay': return isPayableInSek(inv)
      case 'paid': return inv.status === 'paid'
      default: return true
    }
  })

  // Payable SEK invoices — the set the pain.001 payment file covers.
  const payableInvoices = invoices.filter(isPayableInSek)
  const total = roundOre(payableInvoices.reduce((sum, row) => sum + Number(row.remaining_amount), 0))

  async function readReceipt(file: File) {
    setReading(true)
    setReceipt(null)
    try {
      const content = await file.text()
      const xml = new DOMParser().parseFromString(content, 'application/xml')
      const message = xml.getElementsByTagNameNS('*', 'OrgnlMsgId')[0]?.textContent?.trim()
      if (!message) throw new Error('Kvittensen saknar betalfilens referens.')
      const list = await fetch(`/api/payment-initiations?kind=supplier_payment&message_id=${encodeURIComponent(message)}`)
      if (!list.ok) throw new Error('Betalfilerna kunde inte läsas.')
      const { data } = await list.json()
      const id = data?.find((row: {message_id: string}) => row.message_id === message)?.id
      if (!id) throw new Error('Ingen betalfil i företaget motsvarar kvittensen.')
      const response = await fetch(`/api/payment-initiations/${id}/status-report`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error?.message || 'Kunde inte läsa bankkvittensen.')
      const labels: Record<string, string> = {
        accepted: 'Godkänd', settled: 'Avräknad', pending: 'Väntar', rejected: 'Avvisad', partially_accepted: 'Delvis godkänd',
      }
      const skipped = body.data.report.unmatched_references.length
      setReceipt(`${message} – ${labels[body.data.initiation.status]}. ${skipped} okända rader. Stäm av mot bankkontot innan bokföring.`)
    } catch (error) {
      setReceipt(error instanceof Error ? error.message : 'Kvittensen kunde inte läsas.')
    } finally {
      setReading(false)
    }
  }

  async function handleGeneratePaymentFile() {
    if (payableInvoices.length === 0) return
    setIsGeneratingFile(true)
    try {
      const res = await fetch('/api/supplier-invoices/payment-file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          supplier_invoice_ids: payableInvoices.map((inv) => inv.id),
          expected_amounts: Object.fromEntries(payableInvoices.map(row => [row.id, Number(row.remaining_amount)])),
          payment_date: stockholmToday(),
        }),
      })
      const result = await res.json()
      if (!res.ok) {
        toast({
          title: t('payment_file_failed'),
          description: result?.error?.message || result?.error || '',
          variant: 'destructive',
        })
        return
      }
      setReview(false)
      // Trigger the download of the generated pain.001 file.
      const blob = new Blob([result.data.file.content], { type: 'application/xml' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = result.data.file.filename
      a.click()
      URL.revokeObjectURL(url)
      toast({
        title: t('payment_file_created'),
        description: t('payment_file_created_description', {
          count: result.data.initiation.payment_count,
        }),
      })
    } catch {
      toast({ title: t('payment_file_failed'), variant: 'destructive' })
    } finally {
      setIsGeneratingFile(false)
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        title={t('title')}
        action={
          canWrite ? (
            <div className="flex flex-wrap items-center gap-2">
              {payableInvoices.length > 0 && (
                <Button
                  variant="outline"
                  onClick={() => { setActiveTab('to_pay'); setReview(true) }}
                  disabled={isGeneratingFile}
                  title={t('payment_file_tooltip')}
                >
                  <FileDown className="mr-2 h-4 w-4" />
                  {t('payment_file_button', { count: payableInvoices.length })}
                </Button>
              )}
              <Link href="/supplier-invoices/new">
                <Button>
                  <Plus className="mr-2 h-4 w-4" />
                  {t('register_invoice')}
                </Button>
              </Link>
            </div>
          ) : (
            <Button
              disabled
              title={t('viewer_disabled_tooltip')}
            >
              <Lock className="mr-2 h-4 w-4" />
              {t('register_invoice')}
            </Button>
          )
        }
      />

      {canWrite && (
        <div className="space-y-2">
          <label className="block text-sm">Läs in bankkvittens (pain.002)
            <input type="file" accept=".xml" disabled={reading} className="block max-w-full" onChange={event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void readReceipt(file)
            }} />
          </label>
          {receipt && <p role="status" className="break-all text-sm">{receipt}</p>}
        </div>
      )}
      {listError && <p role="alert">Fakturorna kunde inte läsas. <Button variant="outline" onClick={fetchInvoices}>Försök igen</Button></p>}
      {!listError && !isLoading && activeTab === 'to_pay' && (
        <section className="space-y-2">
          <p>Betalfil i SEK · {payableInvoices.length} fakturor · Kontrollsumma {formatAmount(total)} kr</p>
          <details>
            <summary>Utanför betalfilen ({invoices.length - payableInvoices.length})</summary>
            <ul>{invoices.filter(row => !isPayableInSek(row)).map(row => (
              <li key={row.id}>{row.supplier_invoice_number} · {formatAmount(row.remaining_amount)} {row.currency} · {row.status}</li>
            ))}</ul>
          </details>
          {canWrite && review && payableInvoices.length > 0 && (
            <Button onClick={handleGeneratePaymentFile} disabled={isGeneratingFile}>
              Ladda ner betalfil för {formatAmount(total)} kr
            </Button>
          )}
        </section>
      )}

      {/* Tabs */}
      {!listError && <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList ref={tabsRef}>
          <TabsTrigger value="all">{t('tab_all')}</TabsTrigger>
          <TabsTrigger value="registered">{t('tab_registered')}</TabsTrigger>
          <TabsTrigger value="approved">{t('tab_approved')}</TabsTrigger>
          <TabsTrigger value="to_pay">{t('tab_to_pay')}</TabsTrigger>
          <TabsTrigger value="paid">{t('tab_paid')}</TabsTrigger>
        </TabsList>

        <TabsContent value={activeTab}>
          <DataList>
            {isLoading ? (
              <div>
                <div className="p-3 border-b border-border">
                  <Skeleton className="h-4 w-full" />
                </div>
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="flex items-center gap-4 p-3 border-b border-border last:border-0">
                    <Skeleton className="h-4 w-12" />
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-4 w-20" />
                    <Skeleton className="h-4 w-20" />
                    <Skeleton className="h-4 w-20" />
                    <Skeleton className="h-4 w-20  ml-auto" />
                    <Skeleton className="h-5 w-16" />
                  </div>
                ))}
              </div>
            ) : filteredInvoices.length === 0 ? (
              <DataListEmpty
                icon={<FileInput className="h-6 w-6" />}
                title={t('empty_title')}
                description={
                  activeTab === 'all'
                    ? t('empty_description_all')
                    : t('empty_description_category')
                }
                action={
                  activeTab === 'all' && canWrite ? (
                    <Button asChild>
                      <Link href="/supplier-invoices/new">{t('register_invoice')}</Link>
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('th_arrival')}</TableHead>
                    <TableHead>{t('th_supplier')}</TableHead>
                    <TableHead>{t('th_invoice_number')}</TableHead>
                    <TableHead>{t('th_invoice_date')}</TableHead>
                    <TableHead>{t('th_due_date')}</TableHead>
                    <TableHead className="text-right">{t('th_amount')}</TableHead>
                    <TableHead className="text-right">{t('th_remaining')}</TableHead>
                    <TableHead>{t('th_status')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredInvoices.map((inv) => (
                    <TableRow key={inv.id}>
                      <TableCell className="font-mono tabular-nums">{inv.arrival_number}</TableCell>
                      <TableCell>
                        <Link href={`/suppliers/${inv.supplier_id}`} className="hover:underline">
                          {inv.supplier?.name || '-'}
                        </Link>
                      </TableCell>
                      <TableCell>
                        <Link href={`/supplier-invoices/${inv.id}`} className="text-primary hover:underline">
                          {inv.supplier_invoice_number}
                        </Link>
                      </TableCell>
                      <TableCell className="tabular-nums">{formatDate(inv.invoice_date)}</TableCell>
                      <TableCell className="tabular-nums">{formatDate(inv.due_date)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatAmount(inv.total)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatAmount(inv.remaining_amount)}</TableCell>
                      <TableCell>
                        <Badge variant={STATUS_VARIANTS[inv.status] || 'secondary'}>
                          {STATUS_LABEL_KEYS[inv.status] ? t(STATUS_LABEL_KEYS[inv.status]) : inv.status}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </DataList>
        </TabsContent>
      </Tabs>}
    </div>
  )
}
