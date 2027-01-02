'use client'

import { useEffect, useRef, useState } from 'react'
import { Download, AlertCircle } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { AccountNumber } from '@/components/ui/account-number'
import { SKV_NE_FIELDS } from '@/lib/reports/sru/skv-field-codes'
import type { NEBalanceRutor, NEDeclaration } from '@/lib/reports/ne-bilaga/types'
import { NE_RUTA_LABELS, NE_SRU_FIELD_CODES } from '@/lib/reports/ne-bilaga/types'
import { completeNE, neBalance, neConfirmations, type NECompletionInput } from '@/lib/reports/ne-bilaga/completion'
import { formatCurrency } from '@/lib/utils'
import { getYearEndApiErrorMessage } from '@/lib/year-end/api-error'
import { downloadSruArchive, reportEndpoint, type DeclarationSelection } from './sru-download'
import { NECompletionFields, parseNEDraft, type NEDraft } from './NECompletionFields'

type Action = 'load' | 'save' | 'approve' | 'draft' | 'final'

export function NEDeclarationView(props: DeclarationSelection) {
  return <PeriodDeclaration key={JSON.stringify([props.companyId, props.periodId])} {...props} />
}

function PeriodDeclaration({ periodId, companyId }: DeclarationSelection) {
  const endpoint = reportEndpoint('ne-bilaga', { periodId, companyId })
  const pending = useRef<AbortController | null>(null)
  const [data, setData] = useState<NEDeclaration | null>(null)
  const [draft, setDraft] = useState<NEDraft>({})
  const [dirty, setDirty] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [busy, setBusy] = useState<Action | null>(null)
  const [error, setError] = useState<{ action: Action; message: string } | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => () => pending.current?.abort(), [])
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const { errors, input } = parseNEDraft(draft)
  const calculation = data && input ? completeNE(data, input) : null
  const confirmations = data ? neConfirmations(data, input ?? {}) : []
  const review = data?.review
  const writable = Boolean(review?.canWrite && review.basis && !conflict)
  const ready = Boolean(review?.approved && review.reviewId && !review.stale && !dirty && !conflict &&
    !review.blockers.length && calculation?.ready && data?.fiscalYear.isClosed && data.taxAnalysis?.blockerCount === 0)
  const canApprove = writable && !ready && calculation?.ready && input?.reviewed &&
    !review?.blockers.length && data?.fiscalYear.isClosed
  const year = data?.fiscalYear.end.slice(0, 4)

  function change(field: keyof NECompletionInput, value: string | boolean) {
    setDraft(current => {
      const next: NEDraft = { ...current, reviewed: false }
      if (field === 'simplified' || field === 'shareSource') delete next.accountsConfirmed
      if (value === '') delete next[field]
      else next[field] = value
      return next
    })
    setDirty(true)
    setSaved(false)
    setError(null)
  }

  function invalidate() {
    setConflict(true)
    setDraft(current => ({ ...current, reviewed: false }))
  }

  async function run(action: Action) {
    if (pending.current) return
    if (action === 'approve' && !canApprove) return
    if (action === 'save' && (!writable || !input || !dirty)) return
    if (action === 'final' && !ready) return

    const controller = new AbortController()
    const { signal } = controller
    pending.current = controller
    setBusy(action)
    setError(null)
    setSaved(false)
    try {
      if (action === 'draft' || action === 'final') {
        await downloadSruArchive(endpoint, action === 'draft', {
          signal,
          reviewId: action === 'final' ? review?.reviewId ?? undefined : undefined,
          fallbackName: `NE_SRU_${year}${action === 'draft' ? '_UTKAST' : ''}.zip`,
          onConflict: invalidate,
        })
        return
      }

      const load = action === 'load'
      const approve = action === 'approve'
      const res = await fetch(endpoint, {
        cache: 'no-store', signal,
        ...(!load && {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ input: { ...input, reviewed: approve }, basis: review?.basis, approve }),
        }),
      })
      const result = await res.json().catch(() => null)
      if (signal.aborted) return
      if (!res.ok || result?.error) {
        if (res.status === 409) invalidate()
        throw new Error(getYearEndApiErrorMessage(result,
          load ? 'NE-bilagan kunde inte hämtas.' : 'NE-bilagan kunde inte sparas.', res.status))
      }
      const next: NEDeclaration | undefined = result?.data
      if (!next?.review?.companyId || (companyId && next.review.companyId !== companyId) ||
          next.fiscalYear?.id !== periodId || !next.completion || !next.review.basis) {
        if (data) invalidate()
        throw new Error('NE-underlaget för valt företag och räkenskapsår kunde inte verifieras. Läs in det igen.')
      }
      setData(next)
      setConflict(false)
      // A retry after a stale basis must preserve edits for a new review.
      if (load && dirty) {
        setDraft(current => ({ ...current, reviewed: false }))
      } else {
        setDraft({ ...next.completion.input, reviewed: next.review.approved && !next.review.stale })
        setDirty(false)
      }
      setSaved(!load)
    } catch (issue) {
      if (!signal.aborted) setError({
        action, message: issue instanceof Error ? issue.message : 'Åtgärden misslyckades. Försök igen.',
      })
    } finally {
      if (!signal.aborted) {
        pending.current = null
        setBusy(null)
      }
    }
  }

  const alert = error && (
    <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
      <AlertCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
      {error.message}
    </p>
  )

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-lg">NE-bilaga för enskild firma</CardTitle>
            {data && <Badge variant={ready ? 'success' : 'warning'}>
              {ready ? 'Granskad för export' : dirty ? 'Osparade ändringar' : 'Utkast'}
            </Badge>}
          </div>
          <p className="text-sm text-muted-foreground">
            NE är en bilaga till Inkomstdeklaration 1. Kontrollera bokföringen, fyll i justeringarna och granska resultatet.
            Nordklart skickar inte in deklarationen.
          </p>
          {data && (
            <p className="break-words text-sm">
              <strong>{data.companyInfo.companyName}</strong> {data.companyInfo.orgNumber}
              <br />{data.fiscalYear.name} · {data.fiscalYear.start} – {data.fiscalYear.end}
            </p>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => run('load')} disabled={Boolean(busy)} variant={data ? 'outline' : 'default'}>
              {busy === 'load' ? 'Hämtar…' : data ? 'Läs in på nytt' : 'Hämta NE-bilaga'}
            </Button>
            {data && draft.shareSource !== 'jointOnly' && (
              <Button variant="outline" onClick={() => run('draft')} disabled={Boolean(busy) || conflict || !review?.canWrite}>
                <Download aria-hidden className="mr-2 h-4 w-4" />
                {busy === 'draft' ? 'Hämtar utkast…' : 'Ladda ner SRU-utkast'}
              </Button>
            )}
          </div>
          {data && <p className="text-sm">
            <strong>Lämna inte in utkastet.</strong> SRU-utkastet innehåller bara bokföringsuppgifter.
            Kompletteringarna och det skattemässiga resultatet ingår först i den granskade exporten nedan.
          </p>}
          {data && !review?.canWrite && <p role="status">Du har läsbehörighet. Be någon med skrivbehörighet att spara och exportera.</p>}
          {dirty && <p className="text-sm text-muted-foreground">Spara innan du byter rapport, företag eller år. Vid ny inläsning behålls dina osparade svar för ny granskning.</p>}
          {(error?.action === 'load' || error?.action === 'draft') && alert}
        </CardContent>
      </Card>

      {data && year && (
        <>
          {(review?.stale || conflict) && <p role="alert" className="rounded-lg border p-4 text-sm">
            Underlaget har ändrats. {conflict && 'Läs in det på nytt. '}Kontrollera alla uppgifter och granska igen innan du exporterar.
          </p>}
          {data.warnings.length > 0 && (
            <ul className="list-disc space-y-1 rounded-lg border border-warning p-4 pl-8 text-sm">
              {data.warnings.map(message => <li key={message}>{message}</li>)}
            </ul>
          )}
          {draft.shareSource !== 'jointOnly' && <NEBookkeeping data={{ ...data, balance: neBalance(data, input ?? {}) }} />}
          <fieldset className="min-w-0 space-y-4" disabled={Boolean(busy) || !writable}>
            <legend className="sr-only">Komplettera NE-bilagan</legend>
            {confirmations.length > 0 && <div className="space-y-2 rounded-md border p-4 text-sm">
              <h3 className="font-medium">Konton som behöver stämmas av</h3>
              <ul className="list-disc space-y-1 pl-5">{confirmations.map(item => <li key={item}>{item}</li>)}</ul>
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={draft.accountsConfirmed === true}
                  onChange={event => change('accountsConfirmed', event.target.checked)} />
                Jag har kontrollerat att varje markerad post hör till företaget och redovisas i rätt ruta enligt underlagen.
              </label>
            </div>}
            {data.bookChecks && (data.bookChecks.adjustments.R13 > 0 || data.bookChecks.adjustments.R14 > 0) &&
              draft.shareSource !== 'jointOnly' && <label className="block text-sm">
                Avstämning av R13 mot 6982 ({data.bookChecks.adjustments.R13} kr) och R14 mot 8314 ({data.bookChecks.adjustments.R14} kr).
                Förklara om ett lägre belopp ska redovisas. Ange inga personuppgifter.
                <textarea className="mt-2 block w-full rounded-md border p-2" maxLength={500}
                  value={String(draft.adjustmentReason ?? '')} onChange={event => change('adjustmentReason', event.target.value)} />
              </label>}
            <NECompletionFields draft={draft} onChange={change} year={year}
              calculation={calculation} errors={errors} />
          </fieldset>
          <Card>
            <CardHeader>
              <CardTitle>Granska och spara</CardTitle>
              <p className="text-sm text-muted-foreground">
                Stäm av mot bokslutet, föregående års NE, slutskattebeskedet och dina egna underlag.
                Kontrollera också om fler bilagor behövs.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              {!calculation && <p role="alert" className="text-sm text-destructive">Rätta de markerade fälten för att beräkna resultatet och spara.</p>}
              {calculation && (
                <div className="space-y-2 rounded-lg bg-muted/50 p-4 text-sm">
                  {input?.shareSource === 'jointOnly'
                    ? <p>R11 från den gemensamma bokföringen ingår inte. Kontrollera din andel i R18 eller R19.</p>
                    : <p className="flex flex-wrap justify-between gap-2">Bokfört resultat R11 <strong>{formatCurrency(data.rutor.R11)}</strong></p>}
                  <p className="flex flex-wrap justify-between gap-2 font-medium">
                    {calculation.rows.R48 > 0 ? 'Underskott R48' : 'Överskott R47'}
                    <strong>{formatCurrency(calculation.rows.R48 || calculation.rows.R47)}</strong>
                  </p>
                  {input?.category && (
                    <p className="text-muted-foreground">
                      Kontrollera beloppet på INK1 i punkt {input.category === 'passive'
                        ? (calculation.rows.R48 > 0 ? '10.4' : '10.3') : (calculation.rows.R48 > 0 ? '10.2' : '10.1')}.
                    </p>
                  )}
                </div>
              )}
              {!!calculation?.warnings.length && <ul className="list-disc space-y-1 pl-5 text-sm">
                {calculation.warnings.map(message => <li key={message}>{message}</li>)}
              </ul>}
              {Boolean(calculation?.errors.length || review?.blockers.length) && <div className="text-sm">
                <h4 className="font-medium">Kvar före export</h4>
                <ul className="list-disc space-y-1 pl-5">
                  {[...new Set([...(review?.blockers ?? []), ...(calculation?.errors ?? [])])]
                    .map(message => <li key={message}>{message}</li>)}
                </ul>
              </div>}
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={draft.reviewed === true}
                  disabled={Boolean(busy) || !writable}
                  onChange={event => change('reviewed', event.target.checked)} />
                Jag har granskat bokföringen, R12–R48 och övriga uppgifter. Jag har kontrollerat att tomma beloppsfält
                saknar belopp eller beräknas automatiskt och att avdragen gäller min verksamhet.
              </label>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => run('save')} disabled={Boolean(busy) || !writable || !dirty || !input}>
                  {busy === 'save' ? 'Sparar…' : 'Spara utkast'}
                </Button>
                <Button onClick={() => run('approve')} disabled={Boolean(busy) || !canApprove}>
                  {busy === 'approve' ? 'Sparar…' : 'Spara granskad NE-bilaga'}
                </Button>
              </div>
              {dirty && <p role="status" className="text-sm">Osparade ändringar. Slutlig export är spärrad tills du har granskat och sparat.</p>}
              {saved && <p role="status" className="text-sm">{ready ? 'Granskningen är sparad.' : 'Utkastet är sparat.'}</p>}
              {(error?.action === 'save' || error?.action === 'approve') && alert}
              {conflict && <Button variant="outline" disabled={Boolean(busy)} onClick={() => run('load')}>Hämta ändrat underlag</Button>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>SRU-filer för NE-bilagan</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <Button disabled={Boolean(busy) || !ready || !review?.canWrite} onClick={() => run('final')}>
                <Download aria-hidden className="mr-2 h-4 w-4" />
                {busy === 'final' ? 'Hämtar filer…' : 'Ladda ner SRU-filer'}
              </Button>
              {error?.action === 'final' && alert}
              {ready && (
                <ol className="list-decimal space-y-1 pl-5">
                  <li>Packa upp ZIP-filen och behåll filnamnen INFO.SRU och BLANKETTER.SRU.</li>
                  <li>Överför båda filerna tillsammans via <a href="https://www.skatteverket.se/filoverforing" target="_blank" rel="noopener noreferrer" className="underline">Skatteverkets Filöverföring</a> när tjänsten är öppen för perioden. Läs och spara kvittensen.</li>
                  <li>Kontrollera NE-bilagan, övriga bilagor och beloppen i Inkomstdeklaration 1. Deklarationen behöver också skrivas under hos Skatteverket.</li>
                </ol>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}

function NEBookkeeping({ data }: { data: NEDeclaration }) {
  const rutaLabels: Record<string, string> = NE_RUTA_LABELS
  const revenueRutor = ['R1', 'R2', 'R3', 'R4'] as const
  const expenseRutor = ['R5', 'R6', 'R7', 'R8', 'R9', 'R10'] as const

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Bokföringen visas i hela kronor. Öppna en rad i resultaträkningen för att se konton och ören.</p>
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
