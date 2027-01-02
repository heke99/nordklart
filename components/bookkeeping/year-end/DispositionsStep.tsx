'use client'

import { useCallback, useEffect, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ArrowRight, AlertTriangle, Loader2 } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import { useToast } from '@/components/ui/use-toast'
import { getYearEndApiErrorMessage } from '@/lib/year-end/api-error'
import { CorporateTaxReview } from '@/components/reports/CorporateTaxReview'
import { DepreciationPanel } from './DepreciationPanel'
import { EfDeclarationSection } from './EfDeclarationSection'
import type {
  DispositionsProposal,
  ProposedDisposition,
  DispositionKind,
} from '@/lib/bokslut/types'

interface DispositionsStepProps {
  periodId: string
  companyId?: string | null
  onBack: () => void
  onContinue: () => void
}

interface UiState {
  /** kind → user-controlled selection state */
  selections: Record<string, { accept: boolean; overrideAmount?: number; lockedSkip: boolean }>
}

interface StagedDisposition {
  adjustment_kind: string
  calculation_payload?: {
    request?: Record<string, unknown>
    proposal?: { amount?: number }
  }
}

type DispositionsResponse = DispositionsProposal & {
  groupTouched?: boolean
  stagedAdjustments?: StagedDisposition[]
}

/**
 * Phase 2 bokslutsdispositioner step. Fetches proposals from the dispositions
 * API, lets the user adjust amounts (or skip) per proposal, then POSTs the
 * accepted ones. Mandatory p-fond reversals (cohort ≥ 6 years old) cannot be
 * skipped — checkbox stays disabled-on.
 *
 * EF companies get an empty `proposals` array from the server, so this step
 * renders a short pass-through note and lets the user continue.
 */
export function DispositionsStep({
  periodId,
  companyId,
  onBack,
  onContinue,
}: DispositionsStepProps) {
  const { toast } = useToast()
  const [proposal, setProposal] = useState<DispositionsProposal | null>(null)
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [ui, setUi] = useState<UiState>({ selections: {} })
  const [review, setReview] = useState<Record<string,number> | null>(null)
  const [editing, setEditing] = useState(false)
  const [posting, setPosting] = useState(false)
  const [postError, setPostError] = useState<string | null>(null)

  // ---- Fetch proposals ----
  const loadProposals = useCallback(async () => {
    setLoading(true)
    setEditing(false)
    setReview(null)
    setPostError(null)
    setFetchError(null)
    try {
      const companySuffix = companyId ? `?company_id=${encodeURIComponent(companyId)}` : ''
      const res = await fetch(
        `/api/bookkeeping/fiscal-periods/${periodId}/bokslutsdispositioner${companySuffix}`,
      )
      const body = await res.json()
      if (!res.ok) {
        setFetchError(getYearEndApiErrorMessage(
          body,
          'Kunde inte ladda dispositioner',
          res.status,
        ))
        return
      }
      const data = body.data as DispositionsResponse
      setProposal(data)
      const selections: UiState['selections'] = {}
      const staged = data.stagedAdjustments ?? []
      for (const p of data.proposals) {
        const key = proposalKey(p)
        const saved = savedDispositionForProposal(p, staged)
        selections[key] = {
          accept: Boolean(p.required) || p.kind === 'bolagsskatt' || (data.groupTouched ? Boolean(saved) :
            p.defaultSelected !== false && !(p.kind === 'sarskild_loneskatt' && p.warnings.length > 0)),
          overrideAmount: saved?.amount ?? p.amount,
          lockedSkip: Boolean(p.required) || p.kind === 'bolagsskatt',
        }
      }
      setUi({ selections })
    } catch (error) {
      setFetchError(error instanceof Error ? error.message : 'Kunde inte ladda dispositioner')
    } finally {
      setLoading(false)
    }
  }, [periodId, companyId])

  useEffect(() => {
    // Defer to the next macrotask so the synchronous setState inside
    // loadProposals does not run directly within the effect body.
    const timer = setTimeout(() => {
      void loadProposals()
    }, 0)
    return () => clearTimeout(timer)
  }, [loadProposals])

  // ---- POST accepted dispositions ----
  const handleCommit = useCallback(async () => {
    if (!proposal) return
    setPosting(true)
    setPostError(null)
    try {
      const items = buildPostItems(proposal, ui)
      const displayed: Record<string,number> = {}
      for (const p of proposal.proposals) {
        const selected = ui.selections[proposalKey(p)]
        if (!selected?.accept) continue
        const amount = isOverridable(p.kind) ? selected.overrideAmount ?? p.amount : p.amount
        displayed[p.kind] = (displayed[p.kind] ?? 0) + amount
      }
      const companySuffix = companyId ? `?company_id=${encodeURIComponent(companyId)}` : ''
      const res = await fetch(`/api/bookkeeping/fiscal-periods/${periodId}/bokslutsdispositioner${companySuffix}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items, expectedAmounts: review ?? displayed }),
      })
      const body = await res.json()
      if (!res.ok) {
        if (res.status === 409 && body.recalculated &&
            items.every(item => Number.isFinite(body.recalculated[item.kind]))) {
          setReview(body.recalculated)
          return
        }
        setPostError(getYearEndApiErrorMessage(
          body,
          'Kunde inte spara dispositioner',
          res.status,
        ))
        return
      }
      const staged = body.data?.staged?.count ?? 0
      toast({
        title: `${staged} disposition${staged === 1 ? '' : 'er'} sparad${
          staged === 1 ? '' : 'e'
        }`,
        description: 'Dispositionerna bokförs först när hela bokslutet verkställs.',
      })
      onContinue()
    } catch (err) {
      setPostError(err instanceof Error ? err.message : 'Okänt fel')
    } finally {
      setPosting(false)
    }
  }, [proposal, ui, review, periodId, companyId, onContinue, toast])

  // ---- Render branches ----
  if (loading) {
    return (
      <Card>
        <CardContent className="p-6 space-y-3">
          <Skeleton className="h-6 w-1/3" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </CardContent>
      </Card>
    )
  }

  if (fetchError) {
    return (
      <Card>
        <CardContent className="p-6">
          <p className="text-destructive">{fetchError}</p>
        </CardContent>
      </Card>
    )
  }

  if (!proposal) return null

  // EF: depreciation can apply (skattemässig hanteras separat); replace the
  // AB-only dispositioner with a NE-bilaga declaration section.
  if (proposal.entityType !== 'aktiebolag') {
    const fiscalYear = parseInt(proposal.fiscalPeriod.period_end.slice(0, 4), 10)
    return (
      <div className="space-y-6">
        <DepreciationPanel
          periodId={periodId}
          companyId={companyId}
          onPosted={() => void loadProposals()}
        />
        <EfDeclarationSection
          fiscalPeriodId={periodId}
          companyId={companyId}
          periodStart={proposal.fiscalPeriod.period_start}
          periodEnd={proposal.fiscalPeriod.period_end}
          fiscalYear={fiscalYear}
        />
        <div className="flex justify-between">
          <Button variant="outline" onClick={onBack}>Tillbaka</Button>
          <Button onClick={onContinue}>
            Fortsätt <ArrowRight className="ml-1 h-4 w-4" />
          </Button>
        </div>
      </div>
    )
  }

  const reconciliation = proposal.proposals.find(p => p.kind === 'sarskild_loneskatt' && !p.lines.length)
  if (reconciliation) {
    return (
      <Card>
        <CardHeader><CardTitle>{reconciliation.label}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p>{reconciliation.description}</p>
          <p role="alert">{reconciliation.warnings.join(' ')}</p>
          <p>Kontrollera bokföringen och pensionsunderlaget i INK2. Läs sedan in dispositionerna igen.</p>
          <div className="flex flex-wrap justify-between gap-2">
            <Button variant="outline" onClick={onBack}>Tillbaka</Button>
            <Button onClick={() => void loadProposals()}>Läs in igen</Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  if (proposal.proposals.length === 0) {
    return (
      <div className="space-y-6">
        <DepreciationPanel
          periodId={periodId}
          companyId={companyId}
          onPosted={() => void loadProposals()}
        />
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Inga dispositioner föreslagna</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Inga ytterligare dispositioner föreslås utifrån det aktuella underlaget.
          </CardContent>
        </Card>
        <div className="flex justify-between">
          <Button variant="outline" onClick={onBack}>Tillbaka</Button>
          <Button onClick={onContinue}>
            Fortsätt <ArrowRight className="ml-1 h-4 w-4" />
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <DepreciationPanel
        periodId={periodId}
        companyId={companyId}
        onPosted={() => void loadProposals()}
      />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Bokslutsdispositioner</CardTitle>
          <p className="text-sm text-muted-foreground">
            Resultat före dispositioner:{' '}
            <span className="tabular-nums font-medium">
              {formatCurrency(proposal.netResultBefore)}
            </span>
            . Justera beloppen och bocka av de dispositioner du vill boka.
          </p>
        </CardHeader>
      </Card>

      {proposal.taxReview && <CorporateTaxReview periodId={periodId} companyId={companyId}
        review={proposal.taxReview} refresh={loadProposals} onEditing={setEditing} />}
      {editing && <p role="status">Spara skatteunderlaget innan du väljer dispositioner.</p>}
      <fieldset disabled={posting || editing || Boolean(proposal.taxReview?.problems.length)} className="space-y-6">
      {proposal.proposals.map((p) => {
        const key = proposalKey(p)
        const sel = ui.selections[key]
        if (!sel) return null
        return (
          <ProposalCard
            key={key}
            proposal={p}
            accept={sel.accept}
            overrideAmount={sel.overrideAmount}
            lockedSkip={sel.lockedSkip}
            onChange={(next) => {
              setReview(null)
              setPostError(null)
              setUi((prev) => ({
                selections: { ...prev.selections, [key]: { ...sel, ...next } },
              }))
            }}
          />
        )
      })}

      </fieldset>
      {review && (
        <Card role="alert">
          <CardHeader>
            <CardTitle className="text-base">Kontrollera omräknade belopp</CardTitle>
            <p className="text-sm">Inget har sparats. Följande belopp ersätter förslagen ovan om du bekräftar.</p>
          </CardHeader>
          <CardContent>
            {buildPostItems(proposal,ui).map(({kind}) => (
              <p key={kind} className="tabular-nums">
                {kind === 'periodiseringsfond_ateforing' ? 'Återföring totalt' : proposal.proposals.find(p => p.kind === kind)?.label}
                {' · '}{formatCurrency(review[kind])}
              </p>
            ))}
          </CardContent>
        </Card>
      )}
      {postError && (
        <Card>
          <CardContent className="p-4 text-sm text-destructive">{postError}</CardContent>
        </Card>
      )}

      <div className="flex justify-between">
        <Button variant="outline" onClick={onBack} disabled={posting}>
          Tillbaka
        </Button>
        <Button onClick={handleCommit} disabled={posting || editing || Boolean(proposal.taxReview?.problems.length)}>
          {posting ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Sparar…
            </>
          ) : (
            <>
              {review ? 'Bekräfta omräknade belopp' : 'Spara valda dispositioner'} <ArrowRight className="ml-1 h-4 w-4" />
            </>
          )}
        </Button>
      </div>
    </div>
  )
}

function savedDispositionForProposal(
  proposal: ProposedDisposition,
  staged: StagedDisposition[],
): { amount?: number } | undefined {
  const saved = staged.find((adjustment) => adjustment.adjustment_kind === proposal.kind)
  if (!saved) return undefined
  const request = saved.calculation_payload?.request
  if (proposal.kind === 'periodiseringsfond_ateforing') {
    const account = proposal.lines[0]?.account_number
    const returns = request?.returns
    if (!account || !returns || typeof returns !== 'object') return undefined
    const amount = (returns as Record<string, unknown>)[account]
    return typeof amount === 'number' ? { amount } : undefined
  }
  const requested =
    request?.desiredAmount
    ?? request?.additionalAmount
    ?? saved.calculation_payload?.proposal?.amount
  return typeof requested === 'number' ? { amount: requested } : {}
}

function ProposalCard({
  proposal,
  accept,
  overrideAmount,
  lockedSkip,
  onChange,
}: {
  proposal: ProposedDisposition
  accept: boolean
  overrideAmount: number | undefined
  lockedSkip: boolean
  onChange: (next: { accept?: boolean; overrideAmount?: number }) => void
}) {
  const overridable = isOverridable(proposal.kind)
  const displayedAmount = overridable ? overrideAmount ?? proposal.amount : proposal.amount

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1">
            <CardTitle className="text-base">{proposal.label}</CardTitle>
            <p className="text-sm text-muted-foreground mt-1">{proposal.description}</p>
            {proposal.required && (
              <Badge variant="warning" className="mt-2 gap-1">
                <AlertTriangle className="h-3.5 w-3.5" /> Obligatorisk
              </Badge>
            )}
          </div>
          <p className="font-display text-2xl tabular-nums shrink-0">
            {formatCurrency(displayedAmount)}
          </p>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {proposal.warnings.map((w, i) => (
          <p key={i} className="text-sm text-warning-foreground">
            {w}
          </p>
        ))}
        {overridable && (
          <div className="flex items-center gap-3">
            <Label htmlFor={`amount-${proposal.kind}`} className="text-sm shrink-0">
              Belopp (kr)
            </Label>
            <Input
              id={`amount-${proposal.kind}`}
              type="number"
              step="1"
              className="max-w-[180px] tabular-nums"
              value={overrideAmount ?? proposal.amount}
              onChange={(e) => {
                const value = parseInt(e.target.value, 10)
                onChange({ overrideAmount: Number.isFinite(value) ? value : 0 })
              }}
            />
          </div>
        )}
        <div className="flex items-center gap-2 pt-1">
          <Checkbox
            id={`accept-${proposalKey(proposal)}`}
            checked={accept}
            disabled={lockedSkip}
            onCheckedChange={(checked) => onChange({ accept: Boolean(checked) })}
          />
          <Label
            htmlFor={`accept-${proposalKey(proposal)}`}
            className="text-sm cursor-pointer select-none"
          >
            {proposal.kind === 'bolagsskatt' ? 'Stäm av och boka eventuell återstående skatt' : accept ? 'Boka denna disposition' : 'Hoppa över'}
            {lockedSkip && (
              <span className="text-muted-foreground ml-2 text-xs">(kan inte hoppas över)</span>
            )}
          </Label>
        </div>
      </CardContent>
    </Card>
  )
}

function isOverridable(kind: DispositionKind): boolean {
  // Bolagsskatt and SLP are derived from posted entries — overriding the amount
  // would silently break the journal posting (the calculator would still
  // recompute server-side). p-fond avsättning and överavskrivningar take a
  // desired amount as input, so editing is meaningful. p-fond återföring is
  // composed of mandatory cohorts and isn't safely editable from a single
  // amount field.
  return kind === 'periodiseringsfond_avsattning' || kind === 'overavskrivningar'
}

function proposalKey(p: ProposedDisposition): string {
  // For återföring there can be multiple cards (one per cohort) — disambiguate
  // by including the line account in the key. For other kinds, the kind is unique.
  if (p.kind === 'periodiseringsfond_ateforing') {
    return `${p.kind}:${p.lines[0]?.account_number ?? 'missing-account'}`
  }
  return p.kind
}

interface PostItem {
  kind: DispositionKind
  [key: string]: unknown
}

function buildPostItems(proposal: DispositionsProposal, ui: UiState): PostItem[] {
  const items: PostItem[] = []
  // Group återföring entries — server expects a single item with a `returns`
  // map keyed by cohort account.
  const ateforingReturns: Record<string, number> = {}
  for (const p of proposal.proposals) {
    const key = proposalKey(p)
    const sel = ui.selections[key]
    if (!sel || !sel.accept) continue

    switch (p.kind) {
      case 'bolagsskatt':
        items.push({ kind: 'bolagsskatt', manualAdjustments: {} })
        break
      case 'sarskild_loneskatt':
        items.push({ kind: 'sarskild_loneskatt' })
        break
      case 'periodiseringsfond_avsattning':
        items.push({
          kind: 'periodiseringsfond_avsattning',
          desiredAmount: sel.overrideAmount ?? p.amount,
        })
        break
      case 'periodiseringsfond_ateforing': {
        const account = p.lines[0]?.account_number
        if (account) ateforingReturns[account] = p.amount
        break
      }
      case 'overavskrivningar':
        items.push({
          kind: 'overavskrivningar',
          additionalAmount: sel.overrideAmount ?? p.amount,
        })
        break
    }
  }
  if (Object.keys(ateforingReturns).length > 0) {
    items.push({ kind: 'periodiseringsfond_ateforing', returns: ateforingReturns })
  }
  return items
}
