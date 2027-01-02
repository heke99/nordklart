'use client'

import { downloadSruArchive, reportEndpoint, type DeclarationSelection } from './sru-download'

import { CorporateTaxReview } from './CorporateTaxReview'
import { PensionReview } from './PensionReview'
import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Download, AlertCircle, Info } from 'lucide-react'
import { AccountNumber } from '@/components/ui/account-number'
import { formatCurrency } from '@/lib/utils'
import { SKV_INK2_FIELDS, SKV_INK2S_FIELDS } from '@/lib/reports/sru/skv-field-codes'
import type { INK2Declaration, INK2RSRUCode } from '@/lib/reports/ink2/types'
import {
  INK2R_RUTA_LABELS,
  INK2S_NUMERIC_CODES,
  INK2R_ASSET_CODES,
  INK2R_EQUITY_LIABILITY_CODES,
  INK2R_INCOME_CODES,
} from '@/lib/reports/ink2/types'

export function INK2DeclarationView(props: DeclarationSelection) {
  return <PeriodDeclaration key={JSON.stringify([props.companyId, props.periodId])} {...props} />
}

function PeriodDeclaration({ periodId, companyId }: DeclarationSelection) {
  const endpoint = reportEndpoint('ink2', { periodId, companyId })
  const [data, setData] = useState<INK2Declaration | null>(null)
  const [loading, setLoading] = useState(false)
  const [editing, setEditing] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchDeclaration = async () => {
    setData(null)
    setEditing(false)
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(endpoint, { cache: 'no-store' })
      const result = await res.json()
      if (!res.ok || result.error || result.data?.fiscalYear?.id !== periodId) {
        setError(typeof result.error === 'string' ? result.error : result.error?.message ?? 'Deklarationen för valt år kunde inte läsas.')
      } else {
        setData(result.data)
      }
    } catch {
      setError('Kunde inte hämta INK2-deklaration')
    } finally {
      setLoading(false)
    }
  }

  const downloadSRU = async () => {
    setError(null)
    setDownloading(true)
    try {
      await downloadSruArchive(endpoint, false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kunde inte ladda ner SRU-filer.')
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* Info card */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">INK2 (Aktiebolag)</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-start gap-2 mb-4 p-3 bg-primary/10 rounded-md">
            <Info className="h-4 w-4 text-primary mt-0.5 shrink-0" />
            <div className="text-sm text-primary space-y-1">
              <p>
                Granska INK2, räkenskapsschemat INK2R och justeringarna i INK2S.
                Kontrollera skattemässiga avdrag och eventuella ytterligare bilagor innan du lämnar uppgifterna.
              </p>
              <ol className="list-decimal space-y-1 pl-5">
                <li>Packa upp ZIP-filen och behåll filnamnen INFO.SRU och BLANKETTER.SRU.</li>
                <li>Överför båda filerna tillsammans i <a href="https://www.skatteverket.se/filoverforing" target="_blank" rel="noopener noreferrer" className="underline">Skatteverkets Filöverföring</a> när tjänsten öppnat för perioden.</li>
                <li>Läs hela mottagningskvittensen och åtgärda eventuella avvisningar.</li>
                <li>En behörig person ska granska och skriva under deklarationen på Mina sidor. Spara kvittensen.</li>
              </ol>
              <p>Nordklart skickar inte in deklarationen. Årsredovisningen lämnas separat till Bolagsverket.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={fetchDeclaration} disabled={loading}>
              {loading ? 'Laddar...' : 'Hämta INK2'}
            </Button>
            {data && (
              <Button variant="outline" onClick={downloadSRU} disabled={downloading || editing || data.taxAnalysis?.blockerCount !== 0}>
                <Download className="h-4 w-4 mr-2" />
                {downloading ? 'Laddar ner...' : 'Ladda ner SRU-filer'}
              </Button>
            )}
          </div>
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

          {data.taxReview && <CorporateTaxReview companyId={companyId} periodId={periodId}
            review={data.taxReview} refresh={fetchDeclaration} onEditing={setEditing} />}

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

          {/* Assets section */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Tillgångar</CardTitle>
            </CardHeader>
            <CardContent>
              <table className="w-full text-sm">
                <tbody>
                  {INK2R_ASSET_CODES.map((code) => (
                    <INK2DeclarationRow
                      key={code}
                      code={code}
                      label={INK2R_RUTA_LABELS[code]}
                      amount={data.ink2r[code]}
                      accounts={data.breakdown[code]?.accounts || []}
                    />
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 font-semibold">
                    <td className="py-2">Summa tillgångar</td>
                    <td className="py-2 text-right">
                      {formatCurrency(data.totals.totalAssets)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </CardContent>
          </Card>

          {/* Equity & Liabilities section */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Eget kapital och skulder</CardTitle>
            </CardHeader>
            <CardContent>
              <table className="w-full text-sm">
                <tbody>
                  {INK2R_EQUITY_LIABILITY_CODES.map((code) => (
                    <INK2DeclarationRow
                      key={code}
                      code={code}
                      label={INK2R_RUTA_LABELS[code]}
                      amount={data.ink2r[code]}
                      accounts={data.breakdown[code]?.accounts || []}
                    />
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 font-semibold">
                    <td className="py-2">Summa eget kapital och skulder</td>
                    <td className="py-2 text-right">
                      {formatCurrency(data.totals.totalEquityLiabilities)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </CardContent>
          </Card>

          {/* Income Statement section */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Resultaträkning</CardTitle>
            </CardHeader>
            <CardContent>
              <table className="w-full text-sm">
                <tbody>
                  {INK2R_INCOME_CODES.map((code) => (
                    <INK2DeclarationRow
                      key={code}
                      code={code}
                      label={INK2R_RUTA_LABELS[code]}
                      amount={data.ink2r[code]}
                      accounts={data.breakdown[code]?.accounts || []}
                    />
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t font-medium">
                    <td className="py-2">Rörelseresultat</td>
                    <td className={`py-2 text-right ${data.totals.operatingResult >= 0 ? 'text-success' : 'text-destructive'}`}>
                      {formatCurrency(data.totals.operatingResult)}
                    </td>
                  </tr>
                  <tr className="border-t-2 font-semibold">
                    <td className="py-2">Årets resultat</td>
                    <td className={`py-2 text-right ${data.totals.resultAfterFinancial >= 0 ? 'text-success' : 'text-destructive'}`}>
                      {formatCurrency(data.totals.resultAfterFinancial)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </CardContent>
          </Card>

          <PensionReview key={data.fiscalYear.id} companyId={companyId} report={data} refresh={fetchDeclaration} />
          {/* INK2S summary */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">INK2S — Skattemässiga justeringar</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="mb-4 text-sm">
                Här visas beräknade belopp och registrerade justeringar. Kontrollera även poster som kräver
                eget underlag, till exempel koncernbidrag, spärrade underskott och skattereduktion för gåvor.
                Ytterligare bilagor kan behövas.
              </p>
              <table className="w-full text-sm">
                <tbody>
                  {SKV_INK2S_FIELDS.map(field => {
                    const code = INK2S_NUMERIC_CODES.find(value => value === field.code)
                    if (!code || (!data.ink2s[code] && !['7650', '7750', '7651'].includes(code))) return null
                    return (
                      <tr key={code} className="border-b">
                        <th scope="row" className="py-2 text-left font-normal">{field.label}</th>
                        <td className="py-2 text-right">{formatCurrency(data.ink2s[code])}</td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  {(['7104', '7114', '7132', '7133'] as const).map(code => (
                    <tr key={code} className="border-t font-semibold">
                      <th scope="row" className="py-2 text-left">INK2 {SKV_INK2_FIELDS.find(field => field.code === code)?.label}</th>
                      <td className="py-2 text-right">{formatCurrency(data.ink2[code] ?? 0)}</td>
                    </tr>
                  ))}
                </tfoot>
              </table>
            </CardContent>
          </Card>
        </>
      )}

      {!data && !loading && !error && (
        <Card>
          <CardContent className="p-8 text-center text-muted-foreground">
            Klicka &quot;Hämta INK2&quot; för att generera deklarationsunderlaget.
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function INK2DeclarationRow({
  code,
  label,
  amount,
  accounts,
}: {
  code: INK2RSRUCode
  label: string
  amount: number
  accounts: Array<{ accountNumber: string; accountName: string; amount: number }>
}) {
  const [expanded, setExpanded] = useState(false)

  if (amount === 0 && accounts.length === 0) return null

  return (
    <>
      <tr
        className={accounts.length > 0 ? "border-b cursor-pointer hover:bg-muted/50" : "border-b"}
        onClick={accounts.length > 0 ? () => setExpanded(!expanded) : undefined}
      >
        <td className="py-2">
          <span className="font-mono text-xs bg-muted px-1 rounded mr-2">{code}</span>
          {accounts.length > 0 ? (
            <button type="button" aria-expanded={expanded} aria-label={`Konton för ${code} ${label}`}
              className="rounded text-left hover:underline focus-visible:outline-2 focus-visible:outline-ring">
              {label}
              <span className="text-xs text-muted-foreground ml-2">({accounts.length} konton)</span>
            </button>
          ) : label}
        </td>
        <td className="py-2 text-right tabular-nums">
          {formatCurrency(amount)}
        </td>
      </tr>
      {expanded && accounts.length > 0 && (
        <tr>
          <td colSpan={2} className="py-2 pl-8 bg-muted/30">
            <table className="w-full text-xs">
              <tbody>
                {accounts.map((acc) => (
                  <tr key={acc.accountNumber}>
                    <td className="py-1">
                      <AccountNumber number={acc.accountNumber} name={acc.accountName} size="sm" />
                    </td>
                    <td className="py-1">{acc.accountName}</td>
                    <td className="py-1 text-right tabular-nums">
                      {formatCurrency(acc.amount)}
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
