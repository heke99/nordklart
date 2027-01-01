'use client'

import { useId, useState } from 'react'
import { assessFramework, FrameworkAssessmentSchema, type FrameworkAssessmentInput } from '@/lib/bokslut/arsredovisning/framework-assessment'

type Answers = FrameworkAssessmentInput
const histories = { first:'Första året', second:'Andra året', established:'Tredje året eller senare' }
const binary = { true:'Ja', false:'Nej' }

// Native number inputs can drop a typed comma before React receives it.
// Keep malformed edits outside the schema even after JSON serialization
// (NaN would turn into null, which means an unanswered question).
const invalidFigure = -1
const decimal = new Intl.NumberFormat('sv-SE', { useGrouping: false, maximumSignificantDigits: 21 })

function readFigure(raw: string): number | undefined {
  const text = raw.trim().replace(/^[,.]/, '0$&')
  if (!text) return undefined
  if (!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[,.]\d+)?$/.test(text)) return invalidFigure
  const [whole, fraction = ''] = text.replace(/[ \u00a0\u202f]/g, '').split(/[,.]/)
  const significant = fraction.replace(/0+$/, '')
  const canonical = whole.replace(/^0+(?=\d)/, '') + (significant ? ',' + significant : '')
  const number = Number(canonical.replace(',', '.'))
  // Do not turn e.g. 3.0000000000000001 into exactly 3 at the audit limit.
  return number <= Number.MAX_SAFE_INTEGER && decimal.format(number) === canonical ? number : invalidFigure
}

function FigureInput({ value, onChange, hint, percent = false }: {
  value?: number | null
  onChange: (number: number | undefined) => void
  hint?: string
  percent?: boolean
}) {
  const [edit, setEdit] = useState<{ raw: string; number?: number }>()
  const errorId = useId()
  const invalid = value != null && (!Number.isFinite(value) || value < 0 || value > (percent ? 100 : Number.MAX_SAFE_INTEGER))
  const shown = edit && edit.number === value ? edit.raw : value == null || value === invalidFigure ? '' : decimal.format(value)
  return <>
    <input type="text" inputMode="decimal" aria-invalid={invalid}
      aria-describedby={[hint, invalid && errorId].filter(Boolean).join(' ') || undefined}
      className="block w-full min-w-0 rounded border bg-background p-2"
      value={shown} onChange={event => {
        const raw = event.target.value
        const number = readFigure(raw)
        setEdit({raw, number})
        onChange(number)
      }} />
    {invalid && <span id={errorId} className="block text-destructive">
      {percent ? 'Ange ett tal från 0 till 100.' : 'Kontrollera talet och antalet siffror.'} Använd komma eller punkt som decimaltecken.
    </span>}
  </>
}

export function FrameworkReview({ purchase, value, onChange, framework = 'k2', overviewYears, hasPrior = false, hasTwoPrior = false }: {
  value: Answers
  purchase?: { company: string, type: 'Abonnemang' | 'Engångsköp' }
  framework?: 'k2' | 'k3'
  overviewYears?: number
  hasPrior?: boolean
  hasTwoPrior?: boolean
  onChange: (input: Answers) => void
}) {
  const turnoverHelp = useId()
  const parsed = FrameworkAssessmentSchema.safeParse(value)
  const assessment = parsed.success ? assessFramework(parsed.data) : null
  const lines = assessment ? [
    {eligible:'K2 kan användas enligt lämnade uppgifter',ineligible:'K2 kan inte användas',missing:'Komplettera uppgifterna för K2'}[assessment.status],
    assessment.version === 'new' ? 'Ny K2-version' : assessment.version === 'previous' ? 'Tidigare K2-version' : 'K2-versionen är inte avgjord.',
    assessment.versionReason,
    ...assessment.reasons,
    ...assessment.missing.filter(line => line !== assessment.versionReason),
    assessment.auditRequired === null ? 'Revisionsfrågan är inte avgjord.' : assessment.auditRequired
            ? 'Revision krävs. Revisorn ska hänvisa till revisionsberättelsen på årsredovisningen. Samordna färdigställande och inlämning med revisorn utanför Nordklart.'
            : 'Inget revisionskrav identifierat enligt uppgifterna.',
  ] : []
  const select = (field: keyof Answers, title:string, choices: Record<string,string> = binary) => (
    <label className="grid gap-1" key={field}>{title}
      <select className="w-full min-w-0 rounded border bg-background p-2" value={String(value[field] ?? '')}
        onChange={event=>{
          const choice = event.target.value
          const next = {...value,[field]:choice === '' ? undefined : choices === binary ? choice === 'true' : choice}
          if (field==='history' && choice!=='established') {
            delete next.overviewHistory
            delete next.penultimate
            delete next.materialDeferredTax
            delete next.buildingRevenuePercent
            delete next.firstK2Application
            delete next.priorK2
            delete next.normallyOutside1B
            if (choice!=='second') delete next.previous
          }
          if ((field === 'articlesRequireAudit' || field === 'registeredAuditorAtYearEnd') && choice !== 'false') {
            delete next.voluntaryAuditorForYear
          }
          if (field==='priorK2' && choice!=='false') delete next.firstK2Application
          if (field==='priorK2' && choice!=='true') delete next.normallyOutside1B
          if (field === 'groupRole' && choice !== value.groupRole) delete next.hasConsolidatingParent
          if (field==='groupRole' && choice!=='parent') {
            delete next.groupHistory
            delete next.groupRegulatedMarket
            delete next.groupSpecialRegulated
            delete next.groupConsolidated
            delete next.preparesGroupAccounts
          }
          // ÅRL 1:3 uses different turnover and balance thresholds before
          // and after eliminations. Preserve headcounts and the separate
          // ABL audit figures, never reinterpret old amounts on a new basis.
          if (field === 'groupConsolidated' && next.groupConsolidated !== value.groupConsolidated) {
            for (const year of ['groupPrevious', 'groupPenultimate'] as const) {
              if (value[year]) next[year] = { employees: value[year].employees }
            }
          }
          if (next.groupHistory !== 'established') {
            delete next.groupPenultimate
            delete next.auditGroupPenultimate
            if (next.groupHistory !== 'second') {
              delete next.groupPrevious
              delete next.auditGroupPrevious
            }
          }
          onChange(next)
        }}>
        <option value="">Ej angivet</option>
        {Object.entries(choices).map(([v,text]) => (
          <option key={v} value={v} disabled={field === 'history' &&
            (((hasPrior || hasTwoPrior) && v === 'first') || (hasTwoPrior && v === 'second'))}>{text}</option>
        ))}
      </select>
    </label>
  )
  const figures = (key: 'previous'|'penultimate'|'groupPrevious'|'groupPenultimate'|'auditGroupPrevious'|'auditGroupPenultimate', title:string) => (
    <fieldset className="grid gap-2 sm:grid-cols-3">
      <legend className="font-medium">{title}</legend>
      {(['employees','balance','turnover'] as const).map(field=><label key={field}>
        {{employees:'Medelantal anställda',balance:'Balansomslutning i kr',turnover:'Nettoomsättning omräknad till tolv månader i kr'}[field]}
        <FigureInput value={value[key]?.[field]} hint={field === 'turnover' ? turnoverHelp : undefined}
          onChange={number=>onChange({...value,[key]:{...value[key],[field]:number}})} />
      </label>)}
    </fieldset>
  )
  const history = select('history', 'Vilket räkenskapsår är detta?', histories)
  const k3 = framework === 'k3'
  const k3Lines = assessment ? [
    assessment.version === 'new' ? 'Ny K3-version' : assessment.version === 'previous' ? 'Tidigare K3-version' : 'K3-versionen är inte avgjord.',
    assessment.versionReason,
    assessment.size === 'small' ? 'Mindre företag enligt uppgifterna.' : assessment.size === 'large'
      ? 'Större företag behöver färdigställa årsredovisningen utanför Nordklart.'
      : 'Komplettera uppgifterna om företagets storlek.',
    lines[lines.length - 1],
  ] : []
  const summary = k3 ? k3Lines : lines
  const parent = value.groupRole === 'parent'
  const hasTurnover = (value.history && value.history !== 'first') ||
    (parent && value.groupHistory && value.groupHistory !== 'first')
  const newRules = value.periodStart >= '2026-01-01' || (value.history==='first' && value.periodStart > '2025-06-30' && value.periodEnd >= '2026-12-31')
  return <details open={k3 || undefined} className="rounded-lg border p-3 text-sm">
    <summary className="cursor-pointer font-semibold">Kontrollera {k3 ? 'K3' : 'K2'} för {value.periodStart} – {value.periodEnd}</summary>
    <div className="mt-3 grid min-w-0 gap-3">
      <p>Utgå från företagets verkliga räkenskapsår, även om äldre år saknas i Nordklart.</p>
      {select('entity','Typ av aktiebolag',{private_ab:'Privat aktiebolag',public_ab:'Publikt aktiebolag'})}
      {history}
      {!k3 && value.history === 'established' && overviewYears !== undefined &&
        (overviewYears === 3 || (overviewYears >= 4 && value.overviewHistory === 'third')) && (
          <label className="grid gap-1">
            Vilket år gäller flerårsöversikten?
            <select id="annual-overview-history" className="w-full min-w-0 rounded border bg-background p-2"
              value={value.overviewHistory ?? ''} onChange={event => {
                const answer = event.target.value
                onChange({ ...value, overviewHistory: answer === 'third' || answer === 'fourth_or_later' ? answer : undefined })
              }}>
              <option value="">Ej angivet</option>
              <option value="third" disabled={overviewYears >= 4}>Tredje räkenskapsåret</option>
              <option value="fourth_or_later">Fjärde räkenskapsåret eller senare</option>
            </select>
            <span>Räkna även förkortade och förlängda räkenskapsår. Från det fjärde året krävs nyckeltal för årets och de tre föregående årens räkenskaper.</span>
          </label>
        )}
      {select('regulatedMarket','Handlas företagets värdepapper på en reglerad eller motsvarande marknad?')}
      {select('specialRegulated','Gäller särskilda redovisningsregler, exempelvis för bank eller försäkring?')}
      {select('groupRole','Koncernroll',{standalone:'Fristående bolag',parent:'Moderföretag, även i en underkoncern',subsidiary:'Dotterföretag som inte är moderföretag'})}
      {hasTurnover && (
        <div id={turnoverHelp} className="space-y-1 rounded bg-muted p-3">
          <p><strong>Räkna om nettoomsättningen för varje jämförelseår.</strong> Multiplicera periodens nettoomsättning
            med 12 och dela med antalet månader i den perioden. Nordklart använder beloppet du anger direkt.</p>
          <p>För 12 månader eller ett redan omräknat belopp anger du summan som den är.
            Både 1 500 000 kr på 6 månader och 4 500 000 kr på 18 månader ger 3 000 000 kr för ett år.</p>
        </div>
      )}
      {value.history && value.history !== 'first' && figures('previous','Föregående räkenskapsår')}
      {value.history === 'established' && figures('penultimate','Året dessförinnan')}
      {parent && <>
        {select('groupHistory','Koncernens räkenskapsår',histories)}
        {select('groupRegulatedMarket','Finns ett koncernföretag på reglerad marknad?')}
        {select('groupSpecialRegulated','Finns särskilt reglerade koncernföretag?')}
        {select('preparesGroupAccounts','Upprättar bolaget koncernredovisning?')}
        {select('groupConsolidated','Har koncerninterna poster eliminerats i koncernens jämförelsetal?')}
        {value.groupHistory && value.groupHistory !== 'first' && (
          <div className="space-y-1">
            <p>Enligt 1 kap. 3 § årsredovisningslagen är gränserna för balansomslutning och nettoomsättning
              40 respektive 80 miljoner kronor efter eliminering och 48 respektive 96 miljoner kronor utan eliminering.</p>
            <p>Om du byter metod behöver du fylla i koncernens belopp igen. Revisionsprövningen enligt 9 kap. 1 §
              aktiebolagslagen använder alltid separata belopp efter eliminering.</p>
          </div>
        )}
        {value.groupHistory && value.groupHistory !== 'first' && figures('groupPrevious','Koncernen föregående år')}
        {value.groupHistory === 'established' && figures('groupPenultimate','Koncernen året dessförinnan')}
        {value.groupHistory && value.groupHistory !== 'first' && figures('auditGroupPrevious','Revisionsprövning efter eliminering föregående år')}
        {value.groupHistory === 'established' && figures('auditGroupPenultimate','Revisionsprövning efter eliminering året dessförinnan')}
      </>}
      {(newRules || k3) && <>
        {select('foreignBranch','Har bolaget haft en filial utomlands under året?')}
        {select('shareBasedPurchases','Har bolaget förvärvat varor eller tjänster mot aktierelaterad ersättning?')}
        {select('compoundInstruments','Har bolaget under året haft egna emitterade skuldebrev som kan regleras med egetkapitalinstrument eller liknande sammansatta finansiella instrument enligt K2 punkt 1.1A h?')}
        {select('crypto','Kryptotillgångar under året',{none:'Inga',occasional_payment:'Enstaka betalningar utan kvarvarande innehav',other:'Övriga innehav eller transaktioner'})}
      </>}
      {newRules && value.history === 'established' && <>
        {select('materialDeferredTax','Finns en väsentlig uppskjuten skatteskuld enligt K2 punkt 1.1B i den senast färdigställda årsredovisningen?')}
        <label>Andel av nettoomsättningen från byggnader i procent enligt senast färdigställd årsredovisning
          <FigureInput value={value.buildingRevenuePercent} percent
            onChange={number=>onChange({...value,buildingRevenuePercent:number})} />
        </label>
      </>}
      {((newRules && value.history === 'established') ||
        (overviewYears !== undefined && (value.history === 'second' || value.history === 'established'))) && <>
        {select('priorK2','Tillämpade bolaget K2 föregående år?')}
        {newRules && value.history === 'established' && value.priorK2 &&
          select('normallyOutside1B','Ligger bolaget normalt utanför begränsningarna i K2 punkt 1.1B?')}
        {!k3 && overviewYears !== undefined && value.priorK2 === false && <>
          {!newRules && value.history === 'established' &&
            select('firstK2Application','Är det första gången bolaget tillämpar K2?')}
          <p>Vid byte från K3 till K2 behöver du kontrollera att bytet är tillåtet, stämma av ingående balans och jämförelsetal samt bedöma om ytterligare upplysningar behövs. Nordklart beskriver bytet och möjlig bristande jämförbarhet i noten om redovisningsprinciper.</p>
        </>}
      </>}
      {select('articlesRequireAudit','Kräver bolagsordningen revision? Svara nej endast om den medger att revisor saknas.')}
      {select('registeredAuditorAtYearEnd','Fanns en registrerad revisor vid årets slut?')}
      {value.registeredAuditorAtYearEnd === false && value.articlesRequireAudit === false &&
        select('voluntaryAuditorForYear','Har bolagsstämman frivilligt utsett en revisor för detta räkenskapsår?')}
      <div role="status" className="space-y-1 rounded bg-muted p-3">
        {assessment ? <>
          <strong>{summary[0]}</strong>
          {summary.slice(1).map((line,i)=><p key={i}>{line}</p>)}
        </> : 'Kontrollera att alla påbörjade talserier är kompletta och att värdena ligger inom gränserna.'}
      </div>
      {!k3 && purchase && assessment && (
        <a className="block underline" download={`Nordklart-K2-${value.periodStart}-${value.periodEnd}.txt`}
          href={`data:text/plain;charset=utf-8,${encodeURIComponent([
            'Nordklart – preliminär K2-bedömning före köp',
            purchase.type, purchase.company.replace(/[\r\n]+/g, ' '),
            `${value.periodStart} – ${value.periodEnd}`, '', ...lines, '',
            ...(hasTurnover ? ['Prövningen utgår från nettoomsättning omräknad till tolv månader för varje jämförelseår.', ''] : []),
            'Gör den slutliga prövningen i årsredovisningen. Efter godkända kontroller kan mindre fristående privata aktiebolag inom K3-stödet få en slutlig PDF. Inlämning sker utanför Nordklart.',
          ].join('\n'))}`}>
          Hämta preliminär K2-bedömning
        </a>
      )}
    </div>
  </details>
}
