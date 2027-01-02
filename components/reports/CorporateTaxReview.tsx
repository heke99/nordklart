'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  interestAssessment, interestReviewSchema, INTEREST_LIMIT, INTEREST_REVIEW_KEY, lossProblem,
  type TaxReview,
} from '@/lib/reports/ink2/tax-review'

type Props = {
  companyId?: string | null
  periodId: string
  review: TaxReview
  refresh: () => Promise<void>
  onEditing?: (dirty: boolean) => void
}

const labels = {
  '7763': '4.14a Tidigare underskott',
  '7671': '4.14b Permanent minskning',
  '7672': '4.14c Spärrat underskott',
  '7754': '4.5c Övriga skattefria intäkter',
  '7652': '4.3b Ej avdragsgill nedskrivning',
  '7653': '4.3c Övriga ej avdragsgilla kostnader',
  '7673': '4.6d Uppräkning av återförda fonder',
  '7764': '4.4b Övriga ej bokförda kostnader',
}
const money = (s: string) => /^\d{1,12}$/.test(s) ? Number(s) : NaN
const inputClass = 'min-w-0 w-full rounded border bg-background p-2'

/** One editor for closing and INK2. Only changed user_input fields are
 * replaced, so automatic adjustments remain automatic on the next read. */
export function CorporateTaxReview({companyId, periodId, review, refresh, onEditing}: Props) {
  const [values, setValues] = useState<Record<string, string>>({})
  const [confirmed, setConfirmed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const saved = review.interest
  const [assessInterest, setAssessInterest] = useState(Boolean(saved || review.interestExpense > 0))
  const [decision, setDecision] = useState({
    income: String(saved?.income ?? Math.max(0, review.interestIncome - review.taxAccountInterest)),
    expense: String(saved?.expense ?? Math.max(0, review.interestExpense)),
    allowance: String(saved?.allowance ?? ''),
    rule: saved?.rule ?? '',
    group: saved ? String(saved.group) : '',
    previousDeduction: String(saved?.previousDeduction ?? 0),
    otherN9Reason: saved?.otherN9Reason ?? false,
    appendixReviewed: saved?.appendixReviewed ?? false,
    evidence: saved?.evidence ?? '',
  })
  const simpleAlone = decision.rule === 'simplified' && decision.group === 'false'
  const interest = {
    ...decision, bookedIncome: review.interestIncome, bookedExpense: review.interestExpense,
    income: money(decision.income), expense: money(decision.expense),
    allowance: simpleAlone ? INTEREST_LIMIT : money(decision.allowance),
    previousDeduction: money(decision.previousDeduction),
    group: decision.group === 'true',
  }
  const parsed = interestReviewSchema.safeParse(interest)
  const assessment = parsed.success ? interestAssessment(parsed.data) : null
  function dirty() {
    onEditing?.(true)
    setConfirmed(false)
    setError('')
  }
  function entered(code: string) {
    if (values[code] !== undefined) return values[code]
    if (!review.manual.includes(code) &&
      ((code === '7754' && review.taxAccountInterest) || (code === '7652' && review.impairment))) return ''
    return String(review.enteredLoss[code] ?? review.fields[code] ?? 0)
  }
  const loss = ['7763','7671','7672'].map(code => money(entered(code)))
  const lossError = lossProblem(loss[0], loss[1], loss[2])
  const field = (code: keyof typeof labels) => (
    <label key={code} className="grid gap-1">
      {labels[code]} (kr)
      <input className={inputClass} inputMode="numeric" value={entered(code)}
        onChange={event => { dirty(); setValues({...values, [code]:event.target.value}) }} />
      {review.fixed[code] > 0 && <span>Varav {review.fixed[code]} kr från andra underlag.</span>}
    </label>
  )
  const interestField = (key: 'income'|'expense'|'allowance'|'previousDeduction', title: string) => (
    <label className="grid gap-1">{title} (kr)
      <input className={inputClass} inputMode="numeric" value={decision[key]}
        onChange={event => { dirty(); setDecision({...decision, [key]:event.target.value, appendixReviewed:false}) }} />
    </label>
  )

  async function save() {
    if (!confirmed || saving) return
    const changes = {...values}
    // An explicit zero documents a taxable receipt or an allowable write-down.
    if (review.taxAccountInterest && !review.manual.includes('7754')) changes['7754'] = entered('7754')
    if (review.impairment && !review.manual.includes('7652')) changes['7652'] = entered('7652')
    const adjustments = Object.entries(changes).map(([code, value]) => ({
      form:'INK2S', field_code:code, amount:money(value) - (review.fixed[code] ?? 0),
      description:'Avstämt mot bokföringen och deklarationsunderlaget för valt år.',
    }))
    if (lossError || adjustments.some(row => !Number.isSafeInteger(row.amount) || row.amount < 0)) {
      return setError(lossError ?? 'Ange hela kronor. Totalen måste täcka belopp från andra underlag.')
    }
    if (assessInterest && (!parsed.success || !decision.group || assessment?.exceedsAllowance ||
        (assessment?.needsAppendix && !decision.appendixReviewed))) {
      return setError('Kontrollera regel, intressegemenskap, fördelat utrymme, tidigare avdrag och hänvisning till underlag. Bekräfta N9 när den behövs.')
    }
    if (!adjustments.length && !assessInterest) return setError('Ange de belopp du vill ändra.')
    setSaving(true)
    try {
      const response = await fetch('/api/bookkeeping/fiscal-periods/' + periodId + '/tax-declaration' +
        (companyId ? '?company_id=' + encodeURIComponent(companyId) : ''), {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({
          declaration_type:'INK2', adjustments,
          answers: assessInterest ? [{question_key:INTEREST_REVIEW_KEY, answer:interest}] : [],
        }),
      })
      if (!response.ok) {
        const body = await response.json().catch(() => null)
        if (typeof body?.error === 'string' && body.error.includes('4.14')) return setError(body.error)
        throw new Error()
      }
      setConfirmed(false)
      onEditing?.(false)
      await refresh()
    } catch {
      setError('Skatteunderlaget kunde inte sparas. Kontrollera beloppen och försök igen.')
    } finally { setSaving(false) }
  }

  return (
    <details open={review.problems.length > 0 || review.warnings.length > 0 || undefined} className="space-y-3 rounded border p-4 text-sm">
      <summary className="cursor-pointer font-semibold">Skatteunderlag för bokslut och INK2</summary>
      <p>Ange totalbelopp per ruta i hela kronor. Ändringar ersätter dina tidigare manuella värden. Spara underlaget först och granska sedan omräknad skatt och fond.</p>
      {review.problems.map(message => <p role="alert" key={message}>{message}</p>)}
      {review.warnings.map(message => <p key={message}>{message}</p>)}
      <fieldset className="space-y-3" disabled={saving}>
        <div className="grid gap-3 sm:grid-cols-3">{field('7763')}{field('7671')}{field('7672')}</div>
        {lossError ? <p role="alert">{lossError}</p> : <p>Utnyttjbart tidigare underskott är {loss[0]-loss[1]-loss[2]} kr. Beloppet i 4.14c redovisas också i 1.2.</p>}
        {review.taxAccountInterest > 0 && <p>8314 har {review.taxAccountInterest} kr i ränta. Ta bara med den skattefria delen i 4.5c. Ange noll om allt är skattepliktigt.</p>}
        {review.impairment !== 0 && <p>Nedskrivning på 7521 är {review.impairment} kr. Ange noll i 4.3b för fullt avdrag.</p>}
        <div className="grid gap-3 sm:grid-cols-2">{field('7754')}{field('7652')}{field('7653')}{field('7764')}</div>
        <p>Schablonintäkt i 4.6a är {review.fields['7654']} kr. Beräknad uppräkning i 4.6d är {review.transition} kr. Kontrollera beskattningsårets start för varje återförd fond.</p>
        {field('7673')}
        <label className="block">
          <input type="checkbox" checked={assessInterest} disabled={Boolean(saved || review.interestExpense > 0)}
            onChange={event => {dirty(); setAssessInterest(event.target.checked)}} /> Granska räntenetto och N9
        </label>
        {assessInterest && <>
          <p>Bokförda finansiella poster är {review.interestIncome} kr i 7417 och {review.interestExpense} kr i 7522. Ange skattemässiga räntor efter undantag.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {interestField('income','Skattepliktig ränteinkomst')}
            {interestField('expense','Ränteutgift före avdragsbegränsning')}
            <label>Regel
              <select className={inputClass} value={decision.rule} onChange={event => {dirty(); setDecision({...decision,rule:event.target.value,appendixReviewed:false})}}>
                <option value="">Välj regel</option><option value="simplified">Förenklingsregeln</option><option value="ebitda">EBITDA-regeln</option>
              </select>
            </label>
            <label>Ingår bolaget i en intressegemenskap?
              <select className={inputClass} value={decision.group} onChange={event => {dirty(); setDecision({...decision,group:event.target.value,appendixReviewed:false})}}>
                <option value="">Välj svar</option><option value="false">Nej</option><option value="true">Ja</option>
              </select>
            </label>
            {!simpleAlone && interestField('allowance','Bolagets avdragsutrymme efter fördelning')}
            {interestField('previousDeduction','Avdrag för tidigare negativa räntenetton')}
          </div>
          <label className="block"><input type="checkbox" checked={decision.otherN9Reason}
            onChange={event => {dirty(); setDecision({...decision,otherN9Reason:event.target.checked,appendixReviewed:false})}} /> Annan grund för N9 finns</label>
          <label className="grid gap-1">Hänvisning till beräkning eller bilaga
            <input className={inputClass} value={decision.evidence} maxLength={500}
              onChange={event => {dirty(); setDecision({...decision,evidence:event.target.value})}} />
          </label>
          {assessment && <p>Räntebegränsningen medför {assessment.addBack} kr i 4.3c. Ange hela beloppet inklusive detta om du ändrar 4.3c manuellt.</p>}
          {assessment?.needsAppendix && <label className="block"><input type="checkbox" checked={decision.appendixReviewed}
            onChange={event => {dirty(); setDecision({...decision,appendixReviewed:event.target.checked})}} /> Jag har stämt av N9 och lämnar bilagan separat. N9 ingår inte i SRU-filerna.</label>}
        </>}
        <label className="block"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /> Jag har kontrollerat beloppen mot bokföringen, tidigare deklaration och relevanta bilagor.</label>
        {error && <p role="alert">{error}</p>}
        <Button type="button" disabled={!confirmed || saving} onClick={save}>Spara skatteunderlag</Button>
      </fieldset>
    </details>
  )
}
