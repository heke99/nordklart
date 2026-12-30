'use client'

import { PAYSLIP_DELIVERY_NOTICE, collectPayslips } from '@/lib/salary/payslip-download'

import { useState, useEffect, useRef, useCallback, use } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from "@/components/ui/skeleton"
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  ArrowLeft, Calculator, Eye, Check, CreditCard, BookOpen,
  ArrowLeftCircle, Loader2, Download, FileDown, Trash2,
} from 'lucide-react'
import { useToast } from '@/components/ui/use-toast'
import { useCanWrite } from '@/lib/hooks/use-can-write'
import { formatCurrency, formatDate } from '@/lib/utils'
import { getErrorMessage } from '@/lib/errors/get-error-message'
import type { SalaryRun, SalaryRunEmployee, Employee, CreateJournalEntryLineInput } from '@/types'
import { MonthReviewNotice } from '@/components/salary/MonthReviewNotice'
import { FUEL_NOT_SUPPORTED, agiPayment } from '@/lib/salary/agi/payment'
import type { MonthReview } from '@/lib/salary/agi/month-review'
import { AGIPanel } from '@/components/salary/AGIPanel'
import { PaymentFilePanel } from '@/components/salary/PaymentFilePanel'
import { TaxPaymentPanel } from '@/components/salary/TaxPaymentPanel'
import { TaxTableStatus } from '@/components/salary/TaxTableStatus'

type SalaryRunWithArbetsgivare = SalaryRun & { arbetsgivare?: string | null }

const STATUS_LABELS: Record<string, string> = {
  draft: 'Utkast',
  review: 'Granskning',
  approved: 'Godkänd',
  paid: 'Betald',
  booked: 'Bokförd',
  corrected: 'Korrigerad',
}

const STATUS_VARIANTS: Record<string, 'default' | 'secondary' | 'success' | 'warning' | 'destructive'> = {
  draft: 'secondary',
  review: 'warning',
  approved: 'default',
  paid: 'success',
  booked: 'success',
  corrected: 'secondary',
}

interface EntryPreview {
  description: string
  lines: CreateJournalEntryLineInput[]
}

interface PreviewData {
  salaryEntry: EntryPreview
  avgifterEntry: EntryPreview
  vacationEntry: EntryPreview | null
}

export default function SalaryRunDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  return <SalaryRunDetail key={id} id={id} />
}

function SalaryRunDetail({ id }: { id: string }) {
  const router = useRouter()
  const { toast } = useToast()
  const { canWrite } = useCanWrite()

  const [run, setRun] = useState<SalaryRun | null>(null)
  const [availableEmployees, setAvailableEmployees] = useState<Employee[]>([])
  const [preview, setPreview] = useState<PreviewData | null>(null)
  const [loading, setLoading] = useState(true)
  const [missingPayslips, setMissingPayslips] = useState<string[]>([])
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const [addEmployeeKey, setAddEmployeeKey] = useState(0)
  const [preferredPaymentFormat, setPreferredPaymentFormat] = useState<'bg_lb' | 'pain001'>('bg_lb')
  const [monthReview, setMonthReview] = useState<MonthReview>(null)
  const [taxConflict, setTaxConflict] = useState(false)
  const [taxPayment, setTaxPayment] = useState<{
    tax_payment_file_generated_at: string | null
    tax_paid_at: string | null
    paymentDeadline: string
    paymentDate: string
    filingDeadline: string
    total_tax: number
    total_avgifter: number
  } | null>(null)

  const [loadError, setLoadError] = useState(false)
  const generation = useRef(0)
  const loadRun = useCallback(async () => {
    const current = ++generation.current
    try {
      const res = await fetch(`/api/salary/runs/${id}`)
      if (!res.ok) throw new Error('salary_run_unavailable')
      const { data } = await res.json()
      if (current !== generation.current) return
      if (data?.id !== id || !Array.isArray(data.employees)) throw new Error('incomplete_roster')
      setRun(data)
      setLoadError(false)
      setMonthReview(data.monthReview)
      setTaxPayment(null)
      setTaxConflict(false)
      if (data.payment_date && data.agi_generated_at && !data.monthReview) {
        const period = data.payment_date.slice(0, 7)
        const txRes = await fetch(`/api/skatteverket/tax-payments/${period}`)
        const tx = txRes.ok ? await txRes.json() : null
        if (current !== generation.current) return
        if (tx?.data?.salary_run_id === id) setTaxPayment(tx.data)
        else setTaxConflict(true)
      }
    } catch {
      if (current !== generation.current) return
      setRun(null)
      setPreview(null)
      setTaxPayment(null)
      setLoadError(true)
    } finally {
      if (current === generation.current) setLoading(false)
    }
  }, [id])

  useEffect(() => {
    let active = true
    async function load() {
      await loadRun()
      if (!active) return
      const [employees, settings] = await Promise.allSettled(
        ['/api/salary/employees', '/api/settings'].map(async url => {
          const response = await fetch(url)
          return response.ok ? (await response.json()).data : null
        })
      )
      if (!active) return
      setAvailableEmployees(employees.status === 'fulfilled' && Array.isArray(employees.value) ? employees.value : [])
      const format = settings.status === 'fulfilled' && settings.value?.preferred_payment_format
      setPreferredPaymentFormat(format === 'pain001' ? 'pain001' : 'bg_lb')
    }
    void load()
    return () => { active = false }
  }, [loadRun])

  async function handleAction(action: string, method: string = 'POST') {
    setActionLoading(action)
    const res = await fetch(`/api/salary/runs/${id}/${action}`, { method })
    if (res.ok) {
      await loadRun()
      toast({ title: 'Status uppdaterad' })
    } else {
      const result = await res.json()
      toast({
        title: 'Kunde inte uppdatera status',
        description: getErrorMessage(result, { context: 'salary', statusCode: res.status }),
        variant: 'destructive',
      })
    }
    setActionLoading(null)
  }

  async function handleDelete() {
    if (!run) return
    const period = `${run.period_year}-${String(run.period_month).padStart(2, '0')}`
    if (!confirm(`Radera utkastet för ${period}? Alla anställda och beräkningar i körningen tas bort. Detta kan inte ångras.`)) return
    setActionLoading('delete')
    const res = await fetch(`/api/salary/runs/${id}`, { method: 'DELETE' })
    if (res.ok) {
      toast({ title: 'Utkast raderat' })
      router.push('/salary')
      return
    }
    const result = await res.json()
    toast({
      title: 'Kunde inte radera utkast',
      description: getErrorMessage(result, { context: 'salary', statusCode: res.status }),
      variant: 'destructive',
    })
    setActionLoading(null)
  }

  async function handleAddEmployee(employeeId: string) {
    setActionLoading('add-employee')
    const res = await fetch(`/api/salary/runs/${id}/employees`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employee_id: employeeId }),
    })
    if (res.ok) {
      await loadRun()
      toast({ title: 'Anställd tillagd' })
    } else {
      const result = await res.json()
      toast({
        title: 'Kunde inte lägga till anställd',
        description: getErrorMessage(result, { context: 'salary', statusCode: res.status }),
        variant: 'destructive',
      })
    }
    setActionLoading(null)
  }

  async function handleCalculate() {
    setActionLoading('calculate')
    const res = await fetch(`/api/salary/runs/${id}/calculate`, { method: 'POST' })
    if (res.ok) {
      const payload = await res.json()
      await loadRun()
      const warnings = (payload.warnings as string[] | undefined) ?? []
      if (warnings.length === 0) {
        toast({ title: 'Beräkning klar' })
      } else {
        for (const warning of warnings) {
          toast({ title: 'Att kontrollera', description: warning })
        }
      }
    } else {
      const result = await res.json()
      toast({
        title: 'Beräkningsfel',
        description: getErrorMessage(result, { context: 'salary', statusCode: res.status }),
        variant: 'destructive',
      })
    }
    setActionLoading(null)
  }

  async function handlePreview() {
    setActionLoading('preview')
    const res = await fetch(`/api/salary/runs/${id}/preview`)
    if (res.ok) {
      const { data } = await res.json()
      setPreview(data)
    }
    setActionLoading(null)
  }

  async function handleBulkPayslipDownload() {
    setActionLoading('bulk_payslip')
    try {
      const periodLabel = `${run!.period_year}-${String(run!.period_month).padStart(2, '0')}`
      setMissingPayslips([])
      const { zip, added, missing } = await collectPayslips(id, periodLabel, employees)
      setMissingPayslips(missing)
      if (added === 0) {
        toast({ title: 'Inga lönespecifikationer kunde laddas ner', variant: 'destructive' })
        return
      }
      const archive = await zip.generateAsync({ type: 'blob' })
      const url = URL.createObjectURL(archive)
      const a = document.createElement('a')
      a.href = url
      a.download = `Lonespec_${periodLabel}.zip`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      toast({
        title: missing.length ? 'Alla lönebesked kunde inte hämtas' : 'Lönespecifikationer nedladdade',
        description: `${added} av ${employees.length} besked i zip-arkivet.`,
        variant: missing.length ? 'destructive' : 'default',
      })
    } catch (err) {
      toast({
        title: 'Kunde inte skapa zip-fil',
        description: err instanceof Error ? err.message : 'Okänt fel',
        variant: 'destructive',
      })
    } finally {
      setActionLoading(null)
    }
  }

  async function handleDownloadAgi() {
    setActionLoading('agi-download')
    const res = await fetch(`/api/salary/runs/${id}/agi/xml`)
    if (!res.ok) {
      const result = await res.json().catch(() => ({ error: 'Kunde inte generera AGI-fil' }))
      toast({
        title: 'AGI-fil kunde inte genereras',
        description: getErrorMessage(result, { context: 'salary', statusCode: res.status }),
        variant: 'destructive',
      })
      setActionLoading(null)
      return
    }
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const periodLabel = run!.payment_date.slice(0, 7).replace('-', '')
    const a = document.createElement('a')
    a.href = url
    a.download = `AGI_${periodLabel}.xml`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    await loadRun()
    toast({ title: 'AGI-fil nedladdad' })
    setActionLoading(null)
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-60" />
        <Skeleton className="rounded-lg h-48" />
      </div>
    )
  }

  if (loadError || !run || run.id !== id) {
    return <div role="alert" className="space-y-3">
      <p>Hela löneunderlaget kunde inte läsas. Kontrollera lönekörningen och försök igen.</p>
      <Button onClick={() => { setLoading(true); void loadRun() }}>Försök igen</Button>
    </div>
  }

  const periodLabel = `${run.period_year}-${String(run.period_month).padStart(2, '0')}`
  const employees = (run.employees || []) as SalaryRunEmployee[]
  const unsupportedFuel = employees.some(row => row.line_items?.some(line => String(line.item_type) === 'benefit_fuel'))
  const stale = run.calculated_revision == null || run.calculated_revision !== run.input_revision
  const addedEmployeeIds = new Set(employees.map(e => e.employee_id))
  const notAdded = availableEmployees.filter(e => !addedEmployeeIds.has(e.id))

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/salary" aria-label="Tillbaka till löner"><ArrowLeft className="h-4 w-4" /></Link>
          </Button>
          <div>
            <h1 className="font-display text-2xl md:text-3xl font-medium tracking-tight">
              Lönekörning {periodLabel}
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Utbetalning: {formatDate(run.payment_date)}
            </p>
          </div>
        </div>
        <Badge variant={STATUS_VARIANTS[run.status] || 'secondary'}>
          {STATUS_LABELS[run.status]}
        </Badge>
      </div>

      {run.status === 'draft' && stale && (
        <p role="status" className="text-sm text-destructive">
          Beräkna lönen innan du granskar den. Tidigare belopp kan vara inaktuella.
        </p>
      )}

      {unsupportedFuel && <p role="alert" className="text-sm text-destructive">{FUEL_NOT_SUPPORTED}</p>}

      {/* Summary cards — recompute from per-employee rows so manual overrides
          (avancerat läge) are reflected immediately, without relying on
          run.total_* columns which are frozen at calculate-time. */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {(() => {
          const { totalTax: effTax, totalAvgifterAmount: effAvgifter } = agiPayment(employees, run.calculation_params)
          const effNet = employees.reduce(
            (s, e) => s + (e.net_salary + (e.tax_withheld - (e.tax_withheld_override ?? e.tax_withheld))),
            0,
          )
          const effEmployerCost = employees.reduce(
            (s, e) => s + e.gross_salary + e.vacation_accrual + e.vacation_accrual_avgifter,
            effAvgifter,
          )
          return [
            { label: 'Brutto', value: run.total_gross },
            { label: 'Skatt', value: effTax },
            { label: 'Netto', value: effNet, accent: true },
            { label: 'Avgifter (AGI)', value: effAvgifter },
            { label: 'Total kostnad', value: effEmployerCost },
          ]
        })().map(({ label, value, accent }) => (
          <Card key={label}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground mb-2">{label}</p>
              <p className={`font-display text-xl font-medium tabular-nums leading-tight ${accent ? 'text-success' : ''}`}>
                {formatCurrency(value)}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Employees */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">Anställda ({employees.length})</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            {employees.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleBulkPayslipDownload}
                disabled={actionLoading === 'bulk_payslip'}
                className="h-8 text-sm"
              >
                {actionLoading === 'bulk_payslip' ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileDown className="mr-1.5 h-3.5 w-3.5" />
                )}
                Ladda ner alla
              </Button>
            )}
            {run.status === 'draft' && canWrite && notAdded.length > 0 && (
              <Select
                key={addEmployeeKey}
                onValueChange={(value) => {
                  handleAddEmployee(value)
                  setAddEmployeeKey(k => k + 1)
                }}
              >
                <SelectTrigger className="w-[200px] h-8 text-sm">
                  <SelectValue placeholder="Lägg till anställd..." />
                </SelectTrigger>
                <SelectContent>
                  {notAdded.map(emp => (
                    <SelectItem key={emp.id} value={emp.id}>{emp.first_name} {emp.last_name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        </CardHeader>
        <p className="px-6 pb-3 text-xs text-muted-foreground">{PAYSLIP_DELIVERY_NOTICE}</p>
        {missingPayslips.length > 0 && (
          <div role="alert" className="px-6 pb-3 text-sm text-destructive">
            Följande lönebesked saknas. Prova att hämta dem enskilt.
            <ul>{missingPayslips.map(name => <li key={name} className="break-all">{name}</li>)}</ul>
          </div>
        )}
        <CardContent className="p-0">
          {employees.length === 0 ? (
            <p className="text-sm text-muted-foreground px-4 py-6 text-center">
              Inga anställda tillagda ännu
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Anställd</TableHead>
                  <TableHead className="hidden md:table-cell text-right">Brutto</TableHead>
                  <TableHead className="hidden lg:table-cell text-right">Skatt</TableHead>
                  <TableHead className="text-right">Netto</TableHead>
                  <TableHead className="hidden lg:table-cell text-right">Avgifter före avrundning</TableHead>
                  <TableHead className="hidden md:table-cell text-right">Semester</TableHead>
                  <TableHead className="text-right w-[80px]">Lönespec</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {employees.map(sre => {
                  const employee = (sre as SalaryRunEmployee & { employee?: { first_name: string; last_name: string; personnummer: string } }).employee
                  const name = employee
                    ? `${employee.first_name} ${employee.last_name}`
                    : `Anställd ${sre.employee_id.slice(0, 8)}...`
                  const taxValue = sre.tax_withheld_override ?? sre.tax_withheld
                  const avgifterValue = sre.avgifter_amount_override ?? sre.avgifter_amount
                  return (
                    <TableRow
                      key={sre.id}
                      className="cursor-pointer"
                      onClick={() => router.push(`/salary/runs/${id}/employees/${sre.employee_id}`)}
                    >
                      <TableCell className="font-medium">
                        <Link
                          href={`/salary/runs/${id}/employees/${sre.employee_id}`}
                          className="hover:underline"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {name}
                        </Link>
                        <span className="md:hidden block text-xs text-muted-foreground font-normal mt-0.5 tabular-nums">
                          Brutto {formatCurrency(sre.gross_salary)}
                        </span>
                      </TableCell>
                      <TableCell className="hidden md:table-cell text-right tabular-nums">{formatCurrency(sre.gross_salary)}</TableCell>
                      <TableCell className="hidden lg:table-cell text-right tabular-nums">{formatCurrency(taxValue)}</TableCell>
                      <TableCell className="text-right tabular-nums font-medium">{formatCurrency(sre.net_salary + (sre.tax_withheld - taxValue))}</TableCell>
                      <TableCell className="hidden lg:table-cell text-right tabular-nums">{formatCurrency(avgifterValue)}</TableCell>
                      <TableCell className="hidden md:table-cell text-right tabular-nums">{formatCurrency(sre.vacation_accrual)}</TableCell>
                      <TableCell className="text-right">
                        <a
                          href={`/api/salary/runs/${id}/payslips/${sre.employee_id}/pdf`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                          title="Visa lönespecifikation"
                        >
                          <FileDown className="h-3.5 w-3.5" />
                          Visa PDF
                        </a>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Calculation breakdown (if available) */}
      {employees.some(e => e.calculation_breakdown) && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Beräkningsdetaljer</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <TaxTableStatus year={run.period_year} compact />
            {employees.filter(e => e.calculation_breakdown).map(sre => {
              const breakdown = sre.calculation_breakdown as { steps?: Array<{ label: string; formula: string; output: number | null }> }
              return (
                <div key={sre.id} className="space-y-2">
                  <h4 className="text-sm font-medium">
                    {(sre as SalaryRunEmployee & { employee?: { first_name: string; last_name: string } }).employee
                      ? `${(sre as SalaryRunEmployee & { employee: { first_name: string; last_name: string } }).employee.first_name} ${(sre as SalaryRunEmployee & { employee: { first_name: string; last_name: string } }).employee.last_name}`
                      : sre.employee_id.slice(0, 8)}
                  </h4>
                  <div className="text-xs space-y-1 bg-muted/50 rounded-lg p-3">
                    {(breakdown?.steps || []).map((step, i) => (
                      <div key={i} className="flex justify-between gap-4">
                        <span className="text-muted-foreground">
                          {step.label}: <span className="font-mono">{step.formula}</span>
                        </span>
                        {step.output !== null && (
                          <span className="font-medium tabular-nums">{formatCurrency(step.output)}</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </CardContent>
        </Card>
      )}

      {/* Journal preview */}
      {preview && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Förhandsgranskning — verifikationer</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            {[preview.salaryEntry, preview.avgifterEntry, preview.vacationEntry, (preview as unknown as Record<string, EntryPreview | null>).pensionEntry].filter(Boolean).map((entry, idx) => (
              <div key={idx} className="space-y-2">
                <h4 className="text-sm font-medium">{entry!.description}</h4>
                <table className="w-full text-xs">
                  <thead className="[&_th]:font-medium [&_th]:text-[11px] [&_th]:uppercase [&_th]:tracking-wider [&_th]:text-muted-foreground">
                    <tr className="border-b">
                      <th className="text-left py-1">Konto</th>
                      <th className="text-left py-1">Beskrivning</th>
                      <th className="text-right py-1">Debet</th>
                      <th className="text-right py-1">Kredit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entry!.lines.map((line, li) => (
                      <tr key={li} className="border-t border-border/30">
                        <td className="py-1.5 tabular-nums font-mono">{line.account_number}</td>
                        <td className="py-1.5 text-muted-foreground">{line.line_description}</td>
                        <td className="py-1.5 text-right tabular-nums">{line.debit_amount ? formatCurrency(line.debit_amount) : ''}</td>
                        <td className="py-1.5 text-right tabular-nums">{line.credit_amount ? formatCurrency(line.credit_amount) : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Payment file — available once the run is approved */}
      {['approved', 'paid', 'booked'].includes(run.status) && (
        <PaymentFilePanel
          salaryRunId={id}
          paymentDate={run.payment_date}
          periodLabel={periodLabel}
          paymentFileFormat={run.payment_file_format}
          paymentFileGeneratedAt={run.payment_file_generated_at}
          defaultFormat={preferredPaymentFormat}
          readOnly={!canWrite}
          onDownloaded={loadRun}
        />
      )}

      {/* Tax payment (skatt + arbetsgivaravgifter) — once AGI has been generated */}
      {run.status === 'booked' && <MonthReviewNotice review={monthReview} period={run.payment_date.slice(0, 7)} />}
      {taxConflict && (
        <p role="alert" className="text-destructive">
          Skattebetalningen kunde inte stämmas av. Kontrollera alla lönekörningar i utbetalningsmånaden före betalning.
        </p>
      )}
      {run.status === 'booked' && run.agi_generated_at && !monthReview && taxPayment && (
        <TaxPaymentPanel
          period={run.payment_date.slice(0, 7)}
          paymentDate={taxPayment.paymentDate}
          filingDeadline={taxPayment.filingDeadline}
          paymentDeadline={taxPayment.paymentDeadline}
          totalTax={taxPayment.total_tax}
          totalAvgifter={taxPayment.total_avgifter}
          paymentFileGeneratedAt={taxPayment?.tax_payment_file_generated_at ?? null}
          taxPaidAt={taxPayment?.tax_paid_at ?? null}
          readOnly={!canWrite}
          onChange={loadRun}
        />
      )}

      {/* AGI (Arbetsgivardeklaration) — available once the run is booked */}
      {run.status === 'booked' && (
        <div className="space-y-3">
          <AGIPanel
            salaryRunId={id}
            arbetsgivare={(run as SalaryRunWithArbetsgivare).arbetsgivare ?? ''}
            period={run.payment_date.slice(0, 7).replace('-', '')}
            filingDeadline={taxPayment?.filingDeadline}
            agiGeneratedAt={run.agi_generated_at}
            agiSubmittedAt={run.agi_submitted_at}
            readOnly={!canWrite || !!monthReview || taxConflict || unsupportedFuel}
            onChange={loadRun}
          />
          {canWrite && !monthReview && !unsupportedFuel && (
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownloadAgi}
                disabled={!!actionLoading}
              >
                {actionLoading === 'agi-download' ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Download className="mr-2 h-4 w-4" />
                )}
                Ladda ner AGI-fil (XML)
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Actions */}
      {canWrite && (
        <div className="flex flex-wrap gap-3 justify-end">
          {run.status === 'draft' && (
            <>
              <Button variant="outline" onClick={handleDelete} disabled={!!actionLoading} className="text-destructive hover:text-destructive mr-auto">
                {actionLoading === 'delete' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
                Radera utkast
              </Button>
              <Button variant="outline" onClick={handleCalculate} disabled={!!actionLoading || employees.length === 0}>
                {actionLoading === 'calculate' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Calculator className="mr-2 h-4 w-4" />}
                Beräkna
              </Button>
              <Button variant="outline" onClick={handlePreview} disabled={!!actionLoading || stale || employees.length === 0}>
                {actionLoading === 'preview' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Eye className="mr-2 h-4 w-4" />}
                Förhandsgranska
              </Button>
              <Button onClick={() => handleAction('review')} disabled={!!actionLoading || stale || employees.length === 0}>
                Till granskning
              </Button>
            </>
          )}
          {run.status === 'review' && (
            <>
              <Button variant="outline" onClick={() => handleAction('revert')} disabled={!!actionLoading}>
                <ArrowLeftCircle className="mr-2 h-4 w-4" />
                Tillbaka till utkast
              </Button>
              <Button variant="outline" onClick={handlePreview} disabled={!!actionLoading}>
                <Eye className="mr-2 h-4 w-4" />
                Förhandsgranska
              </Button>
              <Button onClick={() => handleAction('approve')} disabled={!!actionLoading}>
                <Check className="mr-2 h-4 w-4" />
                Godkänn
              </Button>
            </>
          )}
          {run.status === 'approved' && (
            <Button onClick={() => handleAction('paid')} disabled={!!actionLoading}>
              <CreditCard className="mr-2 h-4 w-4" />
              Markera som betald
            </Button>
          )}
          {run.status === 'paid' && (
            <Button onClick={() => handleAction('book')} disabled={!!actionLoading}>
              {actionLoading === 'book' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <BookOpen className="mr-2 h-4 w-4" />}
              Bokför
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
