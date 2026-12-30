'use client'

import { useId, useState } from 'react'
import { salaryPaymentProblem } from '@/lib/salary/payment/payment-day'
import { bankgiroLbAvailable } from '@/lib/salary/payment/lb-availability'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Download, Loader2, CheckCircle2, ChevronDown, Info } from 'lucide-react'
import { useToast } from '@/components/ui/use-toast'
import { getErrorMessage } from '@/lib/errors/get-error-message'

type PaymentFormat = 'bg_lb' | 'pain001'

interface PaymentFilePanelProps {
  salaryRunId: string
  paymentDate: string
  periodLabel: string
  paymentFileFormat: string | null
  paymentFileGeneratedAt: string | null
  defaultFormat: PaymentFormat
  readOnly?: boolean
  onDownloaded?: () => void
}

const FORMAT_LABEL: Record<PaymentFormat, string> = {
  bg_lb: 'Bankgirot LB-fil',
  pain001: 'ISO 20022 pain.001 (XML)',
}

const FORMAT_DESCRIPTION: Record<PaymentFormat, string> = {
  bg_lb: 'Kräver bankgironummer och ett aktivt avtal för LB. Banken kan ha tidigare bryttider.',
  pain001: 'Kontrollera att banken stöder pain.001.001.03 för löner i SEK och att ert avtal omfattar filimport. Företagets IBAN och BIC krävs.',
}

const LB_DATES = 'Bankgirot tar emot LB-filer senast 3 december 2026. Sista betaldag är 4 december 2026.'

export function PaymentFilePanel({
  salaryRunId,
  paymentDate,
  periodLabel,
  paymentFileFormat,
  paymentFileGeneratedAt,
  defaultFormat,
  readOnly,
  onDownloaded,
}: PaymentFilePanelProps) {
  const { toast } = useToast()
  const formatId = useId()
  const [selection, setFormat] = useState<PaymentFormat>(defaultFormat)
  const paymentProblem = salaryPaymentProblem(paymentDate)
  const lbAvailable = bankgiroLbAvailable(paymentDate)
  // Never substitute a different bank format without an explicit choice.
  const format = selection === 'bg_lb' && !lbAvailable ? '' : selection
  const [downloading, setDownloading] = useState(false)
  const [showInstructions, setShowInstructions] = useState(false)

  const endpoint =
    format === 'bg_lb'
      ? `/api/salary/runs/${salaryRunId}/payment/bg-lb`
      : `/api/salary/runs/${salaryRunId}/payment/pain001`

  async function handleDownload() {
    if (!format) return
    const problem = salaryPaymentProblem(paymentDate)
    if (problem) {
      toast({ title: 'Kontrollera utbetalningsdagen', description: problem, variant: 'destructive' })
      return
    }
    if (format === 'bg_lb' && !bankgiroLbAvailable(paymentDate)) {
      toast({ title: 'LB-filen är inte tillgänglig', description: LB_DATES, variant: 'destructive' })
      return
    }
    setDownloading(true)
    try {
      const res = await fetch(endpoint)
      if (!res.ok) {
        const result = await res.json().catch(() => ({ error: 'Kunde inte generera betalfil' }))
        toast({
          title: 'Betalfil kunde inte genereras',
          description: getErrorMessage(result, { context: 'salary', statusCode: res.status }),
          variant: 'destructive',
        })
        return
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const ext = format === 'bg_lb' ? 'txt' : 'xml'
      a.download = `lon_${periodLabel}.${ext}`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      toast({ title: 'Betalfil nedladdad' })
      onDownloaded?.()
    } finally {
      setDownloading(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Betalfil till bank</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {paymentFileFormat && paymentFileGeneratedAt && (
          <div className="flex items-start gap-2 text-sm text-muted-foreground">
            <CheckCircle2 className="h-4 w-4 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            <div>
              Senast genererad:{' '}
              <span className="text-foreground">
                {FORMAT_LABEL[paymentFileFormat as PaymentFormat] ?? paymentFileFormat}
              </span>{' '}
              ({new Date(paymentFileGeneratedAt).toLocaleString('sv-SE')})
            </div>
          </div>
        )}

        {!readOnly && (
          <>
            <div className="space-y-1">
              <label htmlFor={formatId} className="text-sm font-medium">Format</label>
              <Select value={format} onValueChange={(v) => setFormat(v as PaymentFormat)}>
                <SelectTrigger id={formatId} className="w-full">
                  <SelectValue placeholder="Välj betalformat" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="bg_lb" disabled={!lbAvailable}>{FORMAT_LABEL.bg_lb}</SelectItem>
                  <SelectItem value="pain001">{FORMAT_LABEL.pain001}</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {!lbAvailable && 'Bankgirot LB är inte tillgängligt för den här lönekörningen. '}
                {LB_DATES}
              </p>
              <p className="text-xs text-muted-foreground">
                {!format && 'Välj ett annat format för den här filen. Dina sparade inställningar ändras inte. '}
                {FORMAT_DESCRIPTION[format || 'pain001']}
              </p>
            </div>

            <p className="text-sm">Planerad utbetalningsdag i filen: {paymentDate}</p>
            {paymentProblem ? <p role="alert">{paymentProblem}</p> : (
              <p className="text-sm text-muted-foreground">
                Kontrollera bankens bryttid för löner och hur många bankdagar i förväg filen ska vara signerad.
              </p>
            )}
            <div className="flex justify-end">
              <Button onClick={handleDownload} disabled={!format || !!paymentProblem || downloading}>
                {downloading ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Download className="mr-2 h-4 w-4" />
                )}
                Ladda ner betalfil
              </Button>
            </div>

            {format && <button
              type="button"
              onClick={() => setShowInstructions(s => !s)}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
              aria-expanded={showInstructions}
            >
              <ChevronDown className={`h-3 w-3 transition-transform ${showInstructions ? 'rotate-180' : ''}`} />
              Så importerar du filen i din bank
            </button>}

            {format && showInstructions && (
              <div className="space-y-2 rounded-md border bg-muted/30 p-3 text-xs">
                <p>Kontrollera filformat, betalningsdag och bryttid med banken innan du laddar upp filen.</p>
                <p>Stäm av mottagare och belopp i internetbanken. Följ bankens rutiner för signering och kontrollera sedan betalningens status.</p>
              </div>
            )}

            <div className="flex items-start gap-2 rounded-md border border-dashed bg-muted/20 p-3 text-xs text-muted-foreground">
              <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <span>
                <strong className="text-foreground">Open Payments / direktbetalning</strong> via PSD2 (utan filimport)
                är planerat för framtiden via Enable Banking. Initiering kräver separat PIS-avtal — vi följer upp när
                tillräckligt många kunder använder lönebetalfiler regelbundet.
              </span>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
