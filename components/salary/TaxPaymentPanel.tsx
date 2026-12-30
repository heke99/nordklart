'use client'

import { useCallback, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Download, Loader2, CheckCircle2, ExternalLink } from 'lucide-react'
import { useToast } from '@/components/ui/use-toast'
import { getErrorMessage } from '@/lib/errors/get-error-message'
import { bankgiroLbAvailable } from '@/lib/salary/payment/lb-availability'
import { roundOre } from '@/lib/money'
import { formatCurrency } from '@/lib/utils'

interface TaxPaymentPanelProps {
  /** YYYY-MM */
  period: string
  paymentDeadline: string
  paymentDate: string
  filingDeadline: string
  totalTax: number
  totalAvgifter: number
  paymentFileGeneratedAt: string | null
  taxPaidAt: string | null
  readOnly?: boolean
  onChange?: () => void
}

/**
 * Generates a Bankgirot LB-fil for paying skatt + arbetsgivaravgifter for an
 * AGI period to Skatteverket Bankgiro 5050-1055 with the company's
 * Skattekontot OCR.
 */
export function TaxPaymentPanel({
  period,
  paymentDeadline, paymentDate, filingDeadline,
  totalTax,
  totalAvgifter,
  paymentFileGeneratedAt,
  taxPaidAt,
  readOnly,
  onChange,
}: TaxPaymentPanelProps) {
  const { toast } = useToast()
  const [downloading, setDownloading] = useState(false)
  const [marking, setMarking] = useState(false)

  const pastBankDate = paymentDate < new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })
  const lbAvailable = bankgiroLbAvailable(paymentDate)
  const totalAmount = roundOre(totalTax + totalAvgifter)

  const handleDownload = useCallback(async () => {
    setDownloading(true)
    try {
      const res = await fetch(`/api/skatteverket/tax-payments/${period}/payment-file`)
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
      a.download = `bg_lb_skatt_${period}.txt`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      toast({ title: 'Betalfil för skatt nedladdad' })
      onChange?.()
    } catch {
      toast({ title: 'Nedladdningen avbröts', description: 'Kontrollera hämtade filer före ett nytt försök.', variant: 'destructive' })
    } finally {
      setDownloading(false)
    }
  }, [period, toast, onChange])

  const handleMarkPaid = useCallback(async () => {
    setMarking(true)
    try {
      const res = await fetch(`/api/skatteverket/tax-payments/${period}/mark-paid`, {
        method: 'POST',
      })
      if (!res.ok) {
        const result = await res.json().catch(() => ({ error: 'Kunde inte markera som betald' }))
        toast({
          title: 'Kunde inte markera som betald',
          description: getErrorMessage(result, { context: 'salary', statusCode: res.status }),
          variant: 'destructive',
        })
        return
      }
      toast({ title: 'Markerad som betald' })
      onChange?.()
    } catch {
      toast({ title: 'Betalningsstatus är okänd', description: 'Ladda om sidan och kontrollera markeringen. Ingen betalning skickas här.', variant: 'destructive' })
    } finally {
      setMarking(false)
    }
  }, [period, toast, onChange])

  if (totalAmount <= 0) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Inbetalning till Skattekontot</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
          <div>
            <p className="text-xs text-muted-foreground">Skatt</p>
            <p className="font-semibold tabular-nums">{formatCurrency(totalTax)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Arbetsgivaravgifter</p>
            <p className="font-semibold tabular-nums">{formatCurrency(totalAvgifter)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Summa enligt AGI</p>
            <p className="font-semibold tabular-nums">{formatCurrency(totalAmount)}</p>
          </div>
        </div>

        <div className="text-sm text-muted-foreground space-y-1">
          <p>
            Mottagare: <span className="text-foreground">Skatteverket Bankgiro 5050-1055</span>
          </p>
          <p>
            Sista deklarationsdag: {filingDeadline}
          </p>
          {lbAvailable ? <p>Planerad betalningsdag i filen: {paymentDate}</p> : (
            <p>Bankgirots LB-tjänst är stängd för denna betalning. {!taxPaidAt && 'Kontrollera bankens bryttider om du behöver göra en inbetalning.'}</p>
          )}
          {lbAvailable && pastBankDate && !taxPaidAt && <p>Betalningsdagen har passerat. Kontrollera skattekontot och bankens bryttider.</p>}
          <p>
            Pengarna ska finnas på skattekontot senast: <span className="text-foreground tabular-nums">{paymentDeadline}</span>
          </p>
          <p className="text-xs">
            Stäm av saldot på skattekontot. Markeringen här skickar inga pengar. Kontrollera ditt 13-siffriga OCR-nummer i{' '}
            <a href="https://www.skatteverket.se/ocr" target="_blank" rel="noopener noreferrer" className="underline">
              Skatteverkets OCR-beräkning
            </a>. Kontrollera även äldre filer och redan registrerade betalningar för att undvika dubbelbetalning.
          </p>
        </div>

        {paymentFileGeneratedAt && (
          <div className="flex items-start gap-2 text-sm text-muted-foreground">
            <CheckCircle2 className="h-4 w-4 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            <div>
              Betalfil senast genererad{' '}
              <span className="text-foreground">
                {new Date(paymentFileGeneratedAt).toLocaleString('sv-SE')}
              </span>
            </div>
          </div>
        )}

        {taxPaidAt && (
          <div className="flex items-start gap-2 text-sm text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4 mt-0.5" />
            <div>
              Markerad som betald{' '}
              <span className="font-medium">{new Date(taxPaidAt).toLocaleString('sv-SE')}</span>
            </div>
          </div>
        )}

        {!readOnly && (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" size="sm" asChild>
              <a
                href="https://www.skatteverket.se/skattekonto"
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="mr-2 h-4 w-4" />
                Skattekontot
              </a>
            </Button>
            {lbAvailable && !taxPaidAt && <Button onClick={handleDownload} disabled={downloading || marking || pastBankDate}>
              {downloading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Download className="mr-2 h-4 w-4" />
              )}
              Ladda ner betalfil
            </Button>}
            {!taxPaidAt && (
              <Button
                variant="outline"
                onClick={handleMarkPaid}
                disabled={downloading || marking}
              >
                {marking ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
                Markera som betald
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
