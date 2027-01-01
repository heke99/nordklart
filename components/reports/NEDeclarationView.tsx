'use client'

import { downloadSruArchive, reportEndpoint, type DeclarationSelection } from './sru-download'

import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Download, AlertCircle } from 'lucide-react'
import { AccountNumber } from '@/components/ui/account-number'
import { SKV_NE_FIELDS } from '@/lib/reports/sru/skv-field-codes'
import type { NEBalanceRutor, NEDeclaration } from '@/lib/reports/ne-bilaga/types'
import { NE_RUTA_LABELS, NE_SRU_FIELD_CODES } from '@/lib/reports/ne-bilaga/types'
import { formatCurrency } from '@/lib/utils'

export function NEDeclarationView(props: DeclarationSelection) {
  return <PeriodDeclaration key={JSON.stringify([props.companyId, props.periodId])} {...props} />
}

function PeriodDeclaration({ periodId, companyId }: DeclarationSelection) {
  const endpoint = reportEndpoint('ne-bilaga', { periodId, companyId })
  const [data, setData] = useState<NEDeclaration | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchDeclaration = async () => {
    setLoading(true)
    setData(null)
    setError(null)
    try {
      const res = await fetch(endpoint, { cache: 'no-store' })
      const result = await res.json()
      if (!res.ok || result.error || result.data?.fiscalYear?.id !== periodId) {
        setError('Kunde inte hämta NE-bilaga')
      } else {
        setData(result.data)
      }
    } catch {
      setError('Kunde inte hämta NE-bilaga')
    } finally {
      setLoading(false)
    }
  }

  const downloadSRU = async () => {
    setError(null)
    setDownloading(true)
    try {
      await downloadSruArchive(endpoint, true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kunde inte ladda ner SRU-filer.')
    } finally {
      setDownloading(false)
    }
  }

  // NE ruta labels (Skatteverket SKV 2161)
  const rutaLabels: Record<string, string> = NE_RUTA_LABELS

  // Categorize rutor
  const revenueRutor = ['R1', 'R2', 'R3', 'R4'] as const
  const expenseRutor = ['R5', 'R6', 'R7', 'R8', 'R9', 'R10'] as const

  return (
    <div className="space-y-4">
      {/* Info card */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">NE-bilaga (Enskild firma)</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground mb-4">
            NE-bilagan används för att deklarera resultat från enskild näringsverksamhet.
            Uppgifterna hämtas från bokföringen för valt räkenskapsår.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={fetchDeclaration} disabled={loading}>
              {loading ? 'Laddar...' : 'Hämta NE-bilaga'}
            </Button>
            {data && (
              <Button variant="outline" onClick={downloadSRU} disabled={downloading}>
                <Download className="h-4 w-4 mr-2" />
                {downloading ? 'Laddar ner…' : 'Ladda ner SRU-utkast'}
              </Button>
            )}
          </div>
          {data && (
            <p className="mt-2 text-sm"><strong>Lämna inte in utkastet.</strong> Det visar bokföringen i hela kronor. Kontorader visas med ören.
              Komplettera och granska R12–R48 i Skatteverkets e-tjänst eller ett deklarationsprogram.
              NE är en bilaga till Inkomstdeklaration 1. Slutlig SRU-export är spärrad.</p>
          )}
        </CardContent>
      </Card>

      {error && (
        <Card>
          <CardContent className="p-8 text-center text-destructive">
            <AlertCircle className="h-6 w-6 mx-auto mb-2" />
            {error}
          </CardContent>
        </Card>
      )}

      {data && (
        <>
          {/* Warnings */}
          {data.warnings.length > 0 && (
            <Card className="border-orange-200 bg-orange-50">
              <CardContent className="py-4">
                <div className="flex items-start gap-2">
                  <AlertCircle className="h-5 w-5 text-orange-600 mt-0.5" />
                  <div>
                    {data.warnings.map((warning, i) => (
                      <p key={i} className="text-sm text-orange-800">{warning}</p>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Company info */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>
                  {data.companyInfo.companyName}
                </CardTitle>
                <Badge className="bg-primary/10 text-primary">
                  {data.fiscalYear.name}
                </Badge>
              </div>
              {data.companyInfo.orgNumber && (
                <p className="text-sm text-muted-foreground">
                  Org.nr: {data.companyInfo.orgNumber}
                </p>
              )}
            </CardHeader>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-lg">Balansräkning B1–B16</CardTitle></CardHeader>
            <CardContent>
              <table className="w-full text-sm">
                <tbody>
                  {(Object.keys(data.balance) as (keyof NEBalanceRutor)[]).map(row => (
                    <tr key={row} className="border-b">
                      <th scope="row" className="py-2 text-left font-normal">
                        {SKV_NE_FIELDS.find(field => field.code === NE_SRU_FIELD_CODES[row])?.label ?? row}
                      </th>
                      <td className="py-2 text-right">{formatCurrency(data.balance[row])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          {/* Revenue section */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Intäkter</CardTitle>
            </CardHeader>
            <CardContent>
              <table className="w-full text-sm">
                <tbody>
                  {revenueRutor.map((ruta) => {
                    const value = data.rutor[ruta]
                    const breakdown = data.breakdown[ruta]
                    return (
                      <NEDeclarationRow
                        key={ruta}
                        ruta={ruta}
                        label={rutaLabels[ruta]}
                        amount={value}
                        accounts={breakdown?.accounts || []}
                      />
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 font-semibold">
                    <td className="py-2">Summa intäkter</td>
                    <td className="py-2 text-right">
                      {formatCurrency(
                        data.rutor.R1 + data.rutor.R2 + data.rutor.R3 + data.rutor.R4
                      )}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </CardContent>
          </Card>

          {/* Expenses section */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Kostnader</CardTitle>
            </CardHeader>
            <CardContent>
              <table className="w-full text-sm">
                <tbody>
                  {expenseRutor.map((ruta) => {
                    const value = data.rutor[ruta]
                    const breakdown = data.breakdown[ruta]
                    return (
                      <NEDeclarationRow
                        key={ruta}
                        ruta={ruta}
                        label={rutaLabels[ruta]}
                        amount={value}
                        accounts={breakdown?.accounts || []}
                        isExpense
                      />
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 font-semibold">
                    <td className="py-2">Summa kostnader</td>
                    <td className="py-2 text-right">
                      {signedAmount(data.rutor.R5 + data.rutor.R6 + data.rutor.R7 +
                        data.rutor.R8 + data.rutor.R9 + data.rutor.R10, true)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </CardContent>
          </Card>

          {/* Result */}
          <Card className="border-2">
            <CardContent className="py-4">
              <div className="flex justify-between items-center">
                <div>
                  <span className="font-mono text-xs bg-muted px-1 rounded mr-2">R11</span>
                  <span className="font-display font-medium text-xl">Årets resultat</span>
                </div>
                <span
                  className={`font-display text-2xl font-medium tabular-nums ${
                    data.rutor.R11 >= 0 ? 'text-success' : 'text-destructive'
                  }`}
                >
                  {formatCurrency(data.rutor.R11)}
                </span>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {!data && !loading && !error && (
        <Card>
          <CardContent className="p-8 text-center text-muted-foreground">
            Klicka &quot;Hämta NE-bilaga&quot; för att generera deklarationsunderlaget.
          </CardContent>
        </Card>
      )}
    </div>
  )
}

// Expense rows carry a positive amount for a normal debit, negative for
// a refund. Keep the entered sign on revenues, including returns.
function signedAmount(amount: number, isExpense = false) {
  return formatCurrency(amount === 0 ? 0 : isExpense ? -amount : amount)
}

function NEDeclarationRow({
  ruta,
  label,
  amount,
  accounts,
  isExpense,
}: {
  ruta: string
  label: string
  amount: number
  accounts: Array<{ accountNumber: string; accountName: string; amount: number }>
  isExpense?: boolean
}) {
  const [expanded, setExpanded] = useState(false)

  // Don't show rows with zero values
  if (amount === 0 && accounts.length === 0) return null

  return (
    <>
      <tr
        className={accounts.length > 0 ? "border-b cursor-pointer hover:bg-muted/50" : "border-b"}
        onClick={accounts.length > 0 ? () => setExpanded(!expanded) : undefined}
      >
        <td className="py-2">
          <span className="font-mono text-xs bg-muted px-1 rounded mr-2">{ruta}</span>
          {accounts.length > 0 ? (
            <button type="button" aria-expanded={expanded} aria-label={`Konton för ${ruta} ${label}`}
              className="rounded text-left hover:underline focus-visible:outline-2 focus-visible:outline-ring">
              {label}
              <span className="text-xs text-muted-foreground ml-2">({accounts.length} konton)</span>
            </button>
          ) : label}
        </td>
        <td className="py-2 text-right">
          {signedAmount(amount, isExpense)}
        </td>
      </tr>
      {expanded && accounts.length > 0 && (
        <tr>
          <td colSpan={2} className="py-2 pl-8 bg-muted/30">
            <table className="w-full text-xs">
              <tbody>
                {accounts.map((acc) => (
                  <tr key={acc.accountNumber}>
                    <td className="py-1"><AccountNumber number={acc.accountNumber} name={acc.accountName} size="sm" /></td>
                    <td className="py-1">{acc.accountName}</td>
                    <td className="py-1 text-right">
                      {signedAmount(acc.amount, isExpense)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </td>
        </tr>
      )}
    </>
  )
}
