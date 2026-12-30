'use client'

import { parseVatControls, type VatControls } from '@/lib/skatteverket/vat-controls'
import { readSkv, type SkvReadError } from '@/lib/skatteverket/read-service'
import { SkvReadNotice } from '@/components/skattekonto/SkvReadNotice'

import { ENABLED_EXTENSION_IDS } from '@/lib/extensions/_generated/enabled-extensions'
import React, { useState, useEffect, useCallback } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Gavel,
  Link2,
  Link2Off,
  Loader2,
  FileCheck,
  Lock,
  Unlock,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react'
import type { VatDeclarationRutor, VatPeriodType } from '@/types'
import { formatRedovisare, formatRedovisningsperiod } from '@/lib/skatteverket/format'
import {
  runVatDeclarationChecks,
  type VatDeclarationCheck,
} from '@/lib/reports/vat-declaration-checks'
import { reportErrorText } from '@/lib/reports/report-error'
import type { RcBasisGap } from '@/lib/reports/rc-basis-gaps'
import { formatDate } from '@/lib/utils'

interface SkatteverketStatus {
  connected: boolean
  expired?: boolean
  canRefresh?: boolean
  scope?: string
  expiresAt?: string
}

/**
 * Codes from /lib/api-client.ts's SkatteverketAuthError that mean "the user
 * needs to reconnect with BankID before this action can succeed". When the API
 * returns one of these codes we flip the local status.expired flag so the
 * "Session utgången" badge + "Förnya session" button surface, even if the
 * upstream /status endpoint hasn't reflected the change yet.
 */
const AUTH_RECONNECT_CODES = new Set([
  'NOT_CONNECTED',
  'SESSION_EXPIRED',
  'REFRESH_EXHAUSTED',
  'TOKEN_REVOKED',
  'TOKEN_CORRUPTED',
  'MISSING_SCOPE',
])

interface SkatteverketPanelProps {
  periodType: VatPeriodType
  year: number
  period: number
  hasData: boolean
  requiresEuReview?: boolean
  fiscalPeriodId?: string
  fiscalPeriodEnd?: string
  onCorrected?: () => Promise<void>
  /**
   * Calculated rutor for the current period. Used to run local pre-flight
   * checks before Skatteverket sees the payload — SKV only validates internal
   * arithmetic consistency, so we have to catch "ruta 30-32 present but
   * 20-24 empty" locally before letting the user submit.
   */
  rutor?: VatDeclarationRutor | null
}

function formatAmount(amount: number): string {
  return amount.toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const SKV_ENABLED = ENABLED_EXTENSION_IDS.has('skatteverket')

export function SkatteverketPanel(props: SkatteverketPanelProps) {
  if (!SKV_ENABLED) return null
  return <SkatteverketPanelInner {...props} />
}

function SkatteverketPanelInner({ periodType, year, period, hasData, requiresEuReview, rutor, fiscalPeriodId, fiscalPeriodEnd, onCorrected }: SkatteverketPanelProps) {
  const [status, setStatus] = useState<SkatteverketStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [lookupError, setLookupError] = useState<SkvReadError | null>(null)
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [checkResult, setCheckResult] = useState<VatControls | 'unconfirmed' | null>(null)
  const kontroller = checkResult && checkResult !== 'unconfirmed' ? checkResult.resultat : []
  const [lockBlockers, setLockBlockers] = useState<Array<{ code: string; message: string }>>([])
  const [signeringslank, setSigneringslank] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState<{
    kvittensnummer?: string
    tidpunkt?: string
  } | null>(null)

  // Local sanity checks against the calculated declaration, run before any
  // SKV call. SKV's "OK" only confirms arithmetic — these checks confirm
  // the declaration looks plausible (no orphaned RC output, no missing
  // basis, no summaMoms drift).
  const localChecks: VatDeclarationCheck[] = rutor ? runVatDeclarationChecks(rutor) : []
  const localErrors = localChecks.filter((c) => c.status === 'ERROR')

  // A partial base does not trigger FK004. Inspect each voucher whenever
  // reverse-charge VAT is present, even when other purchases have full bases.
  const checkRc = !!rutor && [rutor.ruta30, rutor.ruta31, rutor.ruta32].some(value => value > 0)
  const [gaps, setGaps] = useState<RcBasisGap[]>([])
  const [gapsLoading, setGapsLoading] = useState(false)
  const [gapError, setGapError] = useState<string | null>(null)
  const localBlocked = !!requiresEuReview || localErrors.length > 0 || (checkRc && (gapsLoading || gaps.length > 0 || !!gapError))
  const [fixingId, setFixingId] = useState<string | null>(null)
  const [gapSelections, setGapSelections] = useState<
    Record<string, { supplierType: 'eu_business' | 'non_eu_business' | 'swedish_business'; supplyType: 'service' | 'goods' }>
  >({})

  useEffect(() => {
    let cancelled = false
    if (!checkRc) {
      // Defer to the next macrotask so the synchronous setState does not run
      // directly within the effect body.
      const timer = setTimeout(() => {
        setGaps([])
        setGapError(null)
        setGapsLoading(false)
      }, 0)
      return () => clearTimeout(timer)
    }
    // Deferred a macrotask so the loading setState does not run synchronously
    // within the effect body.
    const loadingTimer = setTimeout(() => {
      if (!cancelled) { setGapError(null); setGapsLoading(true) }
    }, 0)
    fetch(
      `/api/reports/vat-declaration/rc-basis-gaps?periodType=${periodType}&year=${year}&period=${period}${fiscalPeriodId ? '&fiscal_period_id=' + encodeURIComponent(fiscalPeriodId) : ''}`,
    )
      .then(async (r) => {
        if (!r.ok) throw new Error('Kunde inte kontrollera momsunderlagen.')
        return r.json()
      })
      .then((j) => {
        if (cancelled) return
        if (!Array.isArray(j?.data?.gaps)) throw new Error('Ogiltigt svar')
        setGapError(null)
        setGaps(j.data.gaps)
      })
      .catch(() => {
        if (cancelled) return
        setGaps([])
        setGapError('Kunde inte kontrollera momsunderlagen. Hämta deklarationen igen.')
      })
      .finally(() => {
        clearTimeout(loadingTimer)
        if (cancelled) return
        setGapsLoading(false)
      })
    return () => {
      cancelled = true
      clearTimeout(loadingTimer)
    }
  }, [checkRc, periodType, year, period, fiscalPeriodId, rutor])

  const handleFixGap = async (gap: RcBasisGap) => {
    const sel = gapSelections[gap.entryId] ?? gap
    setFixingId(gap.entryId)
    setError(null)
    try {
      const res = await fetch('/api/reports/vat-declaration/rc-basis-gaps/fix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entryId: gap.entryId,
          missingBasisAmount: gap.missingBasisAmount,
          supplierType: sel.supplierType,
          supplyType: sel.supplyType,
        }),
      })
      const result = await res.json()
      if (!res.ok) {
        setError(reportErrorText(result?.error, 'Kunde inte korrigera verifikationen'))
      } else {
        await onCorrected?.()
        setGaps((prev) => prev.filter((g) => g.entryId !== gap.entryId))
        setSuccess(
          `Verifikation ${gap.voucherSeries}-${gap.voucherNumber} korrigerad. Storno + ny verifikation skapad.`,
        )
      }
    } catch {
      setError('Kunde inte korrigera verifikationen')
    } finally {
      setFixingId(null)
    }
  }

  /**
   * Apply an API JSON error result. When the error indicates the SKV session
   * has expired/been revoked/lost scope, immediately reflect that in the
   * local status so the "Förnya session" CTA appears next to the message —
   * the user shouldn't have to wait for /status to catch up.
   */
  const applyApiError = useCallback((res: Response, result: { error?: unknown; code?: string } | null) => {
    if (res.ok && !result?.error) return false
    setError(reportErrorText(result?.error, 'Åtgärden kunde inte genomföras.'))
    if (result?.code && AUTH_RECONNECT_CODES.has(result.code)) {
      setStatus((prev) => prev ? { ...prev, expired: true } : prev)
    }
    return true
  }, [])

  const restoreFocus = React.useRef(false)
  const statusHeading = React.useRef<HTMLParagraphElement>(null)
  const retryPanel = React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    if (!restoreFocus.current || loading) return
    restoreFocus.current = false
    if (document.activeElement !== document.body) return
    const target = lookupError ? retryPanel.current?.querySelector('button') : statusHeading.current
    target?.focus()
  }, [loading, lookupError])

  const fetchStatus = useCallback(async () => {
    setLoading(true)
    const result = await readSkv('status')
    setLookupError(result.data?.disabled ? 'disabled' : result.error)
    setStatus(result.data?.disabled ? null : result.data)
    setLoading(false)
  }, [])

  useEffect(() => {
    // Defer to the next macrotask so the synchronous setState inside
    // fetchStatus does not run directly within the effect body.
    const timer = setTimeout(() => {
      fetchStatus()

      // Check URL params for OAuth callback results
      const params = new URLSearchParams(window.location.search)
      if (params.get('skv_connected') === 'true') {
        setSuccess('Ansluten till Skatteverket')
        // Clean URL
        const url = new URL(window.location.href)
        url.searchParams.delete('skv_connected')
        window.history.replaceState({}, '', url.toString())
      }
      const skvError = params.get('skv_error')
      if (skvError) {
        setError(decodeURIComponent(skvError))
        const url = new URL(window.location.href)
        url.searchParams.delete('skv_error')
        window.history.replaceState({}, '', url.toString())
      }
    }, 0)
    return () => clearTimeout(timer)
  }, [fetchStatus])

  const handleConnect = () => {
    window.location.href = '/api/extensions/ext/skatteverket/authorize'
  }

  const handleDisconnect = async () => {
    setSuccess(null)
    setActionLoading('disconnect')
    setError(null)
    try {
      const res = await fetch('/api/extensions/ext/skatteverket/disconnect', {
        method: 'POST',
      })
      if (res.ok) {
        setStatus({ connected: false })
        setSuccess(null)
        setCheckResult(null)
        setSigneringslank(null)
        setSubmitted(null)
      } else {
        setError('Kunde inte koppla bort')
      }
    } catch {
      setError('Kunde inte koppla bort')
    } finally {
      setActionLoading(null)
    }
  }

  function showControls(data: unknown, draft: boolean) {
    const controls = parseVatControls(data)
    if (!controls) {
      setError('Ofullständigt svar från Skatteverket. Kontrollera status innan du försöker igen.')
      return
    }
    setCheckResult(controls)
    if (controls.status === 'ERROR') {
      setError('Valideringsfel hos Skatteverket. Kontrollera deklarationen innan du går vidare.')
    } else if (controls.status === 'WARNING') {
      setError('Varning från Skatteverket. Granska deklarationen innan du går vidare.')
    } else {
      setSuccess(draft
        ? 'Utkast sparat i Eget utrymme hos Skatteverket'
        : 'Skatteverket har inga tekniska invändningar mot deklarationen. Kontrollera siffrorna i förhandsgranskningen innan du skickar in.')
    }
  }

  const handleValidate = async () => {
    if (localBlocked) {
      setError(
        'Lokala kontroller hittade fel i bokföringen. Åtgärda dessa innan ' +
        'du skickar till Skatteverket.',
      )
      return
    }
    setSuccess(null)
    setLockBlockers([])
    setActionLoading('validate')
    setError(null)
    setCheckResult('unconfirmed')
    try {
      const res = await fetch('/api/extensions/ext/skatteverket/declaration/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ periodType, year, period, fiscalPeriodId }),
      })
      const result = await res.json()
      if (!applyApiError(res, result)) showControls(result?.data, false)
    } catch {
      setError('Kunde inte validera deklarationen')
    } finally {
      setActionLoading(null)
    }
  }

  const handleSaveDraft = async () => {
    if (localBlocked) {
      setError(
        'Lokala kontroller hittade fel i bokföringen. Åtgärda dessa innan ' +
        'du sparar utkastet hos Skatteverket.',
      )
      return
    }
    setSuccess(null)
    setLockBlockers([])
    setCheckResult('unconfirmed')
    setSigneringslank(null)
    setActionLoading('draft')
    setError(null)
    try {
      const res = await fetch('/api/extensions/ext/skatteverket/declaration/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ periodType, year, period, fiscalPeriodId }),
      })
      const result = await res.json()
      if (!applyApiError(res, result)) showControls(result?.data, true)
    } catch {
      setError('Kunde inte spara utkast')
    } finally {
      setActionLoading(null)
    }
  }

  const handleLock = async (force: boolean = false) => {
    setSuccess(null)
    setActionLoading('lock')
    setError(null)
    setLockBlockers([])
    try {
      // The server re-runs the local checks + GL reconciliation before
      // locking — a declaration that disagrees with the ledger must never
      // be locked silently. 409 returns the blockers; the user can force
      // past them only after explicit review.
      const res = await fetch(
        `/api/extensions/ext/skatteverket/declaration/lock?redovisare=${encodeURIComponent(
          await getRedovisare()
        )}&redovisningsperiod=${getRedovisningsperiod()}` +
        `&period_type=${periodType}&year=${year}&period=${period}` +
        (fiscalPeriodId ? '&fiscal_period_id=' + encodeURIComponent(fiscalPeriodId) : '') +
        (force ? '&force=true' : ''),
        { method: 'PUT' }
      )
      if (res.status === 409) {
        const result = await res.json()
        setLockBlockers(result?.can_force === true ? result.blockers ?? [] : [])
        setError(reportErrorText(result?.error, 'Deklarationen kan inte låsas på grund av avvikelser.'))
        return
      }
      const result = await res.json()
      if (applyApiError(res, result)) {
        // surfaced + status updated; nothing more to do
      } else if (typeof result?.data?.signeringsLank === 'string' && result.data.signeringsLank.trim()) {
        setSigneringslank(result.data.signeringsLank)
        setSuccess('Utkastet är låst. Öppna signeringslänken för att signera med BankID.')
      } else {
        setError('Signeringslänk saknas. Kontrollera utkastets status.')
      }
    } catch {
      setError('Kunde inte låsa utkastet')
    } finally {
      setActionLoading(null)
    }
  }

  const handleUnlock = async () => {
    setSuccess(null)
    setActionLoading('unlock')
    setError(null)
    try {
      const res = await fetch(
        `/api/extensions/ext/skatteverket/declaration/lock?redovisare=${encodeURIComponent(
          await getRedovisare()
        )}&redovisningsperiod=${getRedovisningsperiod()}`,
        { method: 'DELETE' }
      )
      const result = await res.json()
      if (applyApiError(res, result)) {
        // surfaced + status updated; nothing more to do
      } else if (result?.success !== true) {
        setError('Kunde inte bekräfta upplåsning av utkastet.')
      } else {
        setSigneringslank(null)
        setSuccess('Utkastet har låsts upp')
      }
    } catch {
      setError('Kunde inte låsa upp utkastet')
    } finally {
      setActionLoading(null)
    }
  }

  const handleCheckSubmitted = async () => {
    setSuccess(null)
    setSubmitted(null)
    setActionLoading('check')
    setError(null)
    try {
      const res = await fetch(
        `/api/extensions/ext/skatteverket/declaration/submitted?redovisare=${encodeURIComponent(
          await getRedovisare()
        )}&redovisningsperiod=${getRedovisningsperiod()}`
      )
      const result = await res.json()
      if (applyApiError(res, result)) {
        // surfaced + status updated; nothing more to do
      } else if (result?.data !== null && (!result?.data || typeof result.data !== 'object' || !Object.keys(result.data).length)) {
        setError('Ofullständigt svar från Skatteverket. Försök igen.')
      } else if (result.data) {
        setSubmitted(result.data)
        setSuccess('Deklarationen har lämnats in')
      } else {
        setSuccess('Ingen inlämnad deklaration hittades för denna period')
      }
    } catch {
      setError('Kunde inte kontrollera inlämningsstatus')
    } finally {
      setActionLoading(null)
    }
  }

  const handleDeleteDraft = async () => {
    setSuccess(null)
    setActionLoading('delete')
    setError(null)
    try {
      const res = await fetch(
        `/api/extensions/ext/skatteverket/declaration/draft?redovisare=${encodeURIComponent(
          await getRedovisare()
        )}&redovisningsperiod=${getRedovisningsperiod()}`,
        { method: 'DELETE' }
      )
      const result = res.status === 204 ? { success: true } : await res.json().catch(() => null)
      if (res.ok && result?.success === true && !result.error) {
        setCheckResult(null)
        setSigneringslank(null)
        setSuccess('Utkastet har raderats från Eget utrymme')
      } else {
        if (!applyApiError(res, result)) {
          setError(`Kunde inte radera utkast (${res.status})`)
        }
      }
    } catch {
      setError('Kunde inte radera utkast')
    } finally {
      setActionLoading(null)
    }
  }

  const handleFetchDraft = async () => {
    setSuccess(null)
    setActionLoading('fetchDraft')
    setError(null)
    try {
      const res = await fetch(
        `/api/extensions/ext/skatteverket/declaration/draft?redovisare=${encodeURIComponent(
          await getRedovisare()
        )}&redovisningsperiod=${getRedovisningsperiod()}`
      )
      const result = await res.json()
      if (applyApiError(res, result)) {
        // surfaced + status updated; nothing more to do
      } else if (result?.data !== null && (!result?.data || typeof result.data !== 'object' || !Object.keys(result.data).length)) {
        setError('Ofullständigt svar från Skatteverket. Försök igen.')
      } else if (!result.data) {
        setSuccess('Inget sparat utkast hittades för perioden')
      } else {
        const locked = result.data?.locked ? ' (låst)' : ''
        const summa = result.data?.momsuppgift?.summaMoms
        const summaLabel = summa !== undefined ? `, summaMoms = ${formatAmount(summa)}` : ''
        setSuccess(`Sparat utkast hittades${locked}${summaLabel}`)
      }
    } catch {
      setError('Kunde inte hämta utkast')
    } finally {
      setActionLoading(null)
    }
  }

  const handleFetchDecided = async () => {
    setSuccess(null)
    setActionLoading('fetchDecided')
    setError(null)
    try {
      const res = await fetch(
        `/api/extensions/ext/skatteverket/declaration/decided?redovisare=${encodeURIComponent(
          await getRedovisare()
        )}&redovisningsperiod=${getRedovisningsperiod()}`
      )
      const result = await res.json()
      if (applyApiError(res, result)) {
        // surfaced + status updated; nothing more to do
      } else if (result?.data !== null && (!result?.data || typeof result.data !== 'object' || !Object.keys(result.data).length)) {
        setError('Ofullständigt svar från Skatteverket. Försök igen.')
      } else if (!result.data) {
        setSuccess('Inget beslut hittades för perioden')
      } else {
        const tid = result.data?.beslutadTidpunkt
        const tidLabel = tid ? ` (beslutad ${new Date(tid).toLocaleDateString('sv-SE')})` : ''
        setSuccess(`Beslut hittades${tidLabel}`)
      }
    } catch {
      setError('Kunde inte hämta beslutade uppgifter')
    } finally {
      setActionLoading(null)
    }
  }

  // Helper to get redovisare from settings
  const getRedovisare = async (): Promise<string> => {
    const res = await fetch('/api/settings')
    if (!res.ok) throw new Error('Kunde inte hämta företagsuppgifter')
    const { data } = await res.json()
    if (!data?.org_number) throw new Error('Organisationsnummer saknas')
    return formatRedovisare(data.org_number, data.entity_type)
  }

  const getRedovisningsperiod = (): string => {
    if (periodType === 'yearly') {
      if (!fiscalPeriodEnd || !fiscalPeriodId) throw new Error('Välj räkenskapsår.')
      return fiscalPeriodEnd.slice(0, 7).replace('-', '')
    }
    return formatRedovisningsperiod(periodType, year, period)
  }

  if (loading) {
    return (
      <Card>
        <CardContent className="p-6 flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Kontrollerar Skatteverket-anslutning...
        </CardContent>
      </Card>
    )
  }

  // Not connected
  if (lookupError) return (
    <div ref={retryPanel}>
      <SkvReadNotice issue={lookupError} label="Skatteverkets anslutning" retry={() => {
        restoreFocus.current = true
        void fetchStatus()
      }} />
    </div>
  )
  if (!status?.connected) {
    return (
      <Card>
        <CardHeader>
          <CardTitle ref={statusHeading} tabIndex={-1} className="text-lg flex items-center gap-2">
            <FileCheck className="h-5 w-5" />
            Skicka till Skatteverket
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <div role="alert" className="flex items-start gap-2 text-sm text-destructive bg-destructive/5 rounded-lg p-3">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <p className="text-sm text-muted-foreground">
            Anslut till Skatteverket med BankID för att skicka momsdeklarationen direkt.
          </p>
          <Button onClick={handleConnect} className="gap-2">
            <Link2 className="h-4 w-4" />
            Anslut med BankID
          </Button>
        </CardContent>
      </Card>
    )
  }

  // Connected — show actions
  const hasErrors = checkResult === 'unconfirmed' || checkResult?.status === 'ERROR'

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle ref={statusHeading} tabIndex={-1} className="text-lg flex items-center gap-2">
            <FileCheck className="h-5 w-5" />
            Skicka till Skatteverket
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="text-success border-success/30 gap-1">
              <CheckCircle2 className="h-3 w-3" />
              Ansluten
            </Badge>
            {status.expired && (
              <>
                <Badge variant="destructive" className="gap-1">
                  <AlertCircle className="h-3 w-3" />
                  Session utgången
                </Badge>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleConnect}
                  className="gap-1.5 h-7"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  Förnya session
                </Button>
              </>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Messages */}
        {error && (
          <div role="alert" className="flex items-start gap-2 text-sm text-destructive bg-destructive/5 rounded-lg p-3">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {lockBlockers.length > 0 && (
          <div className="space-y-2 text-sm bg-destructive/5 rounded-lg p-3">
            <ul className="space-y-1.5">
              {lockBlockers.map((b) => (
                <li key={b.code} className="flex items-start gap-2 text-destructive">
                  <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                  <span>{b.message}</span>
                </li>
              ))}
            </ul>
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleLock(true)}
              disabled={localBlocked || hasErrors || actionLoading !== null}
              className="gap-1.5"
            >
              Jag har granskat avvikelserna — lås ändå
            </Button>
          </div>
        )}
        {success && !error && (
          <div role="status" className="flex items-start gap-2 text-sm text-success bg-success/5 rounded-lg p-3">
            <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{success}</span>
          </div>
        )}

        {/* Local pre-flight check results — surfaced separately from SKV's
            kontroller so the user knows these are Nordklart's own sanity checks,
            not Skatteverket's. ERRORs block the submit/validate buttons. */}
        {localChecks.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Lokala kontroller
            </p>
            {localChecks.map((c, i) => (
              <div
                key={`${c.code}-${i}`}
                className={`flex items-start gap-2 text-sm rounded-lg p-2.5 ${
                  c.status === 'ERROR'
                    ? 'bg-destructive/5 text-destructive'
                    : 'bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200'
                }`}
              >
                {c.status === 'ERROR' ? (
                  <ShieldAlert className="h-4 w-4 mt-0.5 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                )}
                <div>
                  <span className="font-mono text-xs mr-1.5">{c.code}</span>
                  {c.message}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Per-voucher RC basis gaps — concrete list of verifikationer that
            triggered RC_BASIS_MISSING, with a one-click korrigera action. */}
        {checkRc && (gapsLoading || gapError || gaps.length > 0) && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Verifikationer som saknar basbelopp
            </p>
            {gapsLoading ? (
              <div className="text-sm text-muted-foreground flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Söker berörda verifikationer...
              </div>
            ) : gapError ? (
              <p className="text-sm text-destructive">{gapError}</p>
            ) : (
              <div className="space-y-2">
                {gaps.map((gap) => {
                  const sel = gapSelections[gap.entryId] ?? gap
                  return (
                    <div
                      key={`${gap.entryId}-${gap.rcOutputAccount}`}
                      className="rounded-lg border bg-card p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium">
                            Verifikation {gap.voucherSeries}-{gap.voucherNumber}
                            <span className="text-muted-foreground font-normal">
                              {' · '}
                              {formatDate(gap.entryDate)}
                            </span>
                          </p>
                          <p className="text-sm text-muted-foreground truncate">
                            {gap.description}
                          </p>
                          <p className="text-xs text-muted-foreground mt-1 tabular-nums">
                            {gap.rcOutputAccount} har{' '}
                            {gap.rcOutputAmount.toLocaleString('sv-SE', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}{' '}
                            kr fiktiv moms — saknar basbelopp{' '}
                            {gap.missingBasisAmount.toLocaleString('sv-SE', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}{' '}
                            kr
                          </p>
                        </div>
                      </div>
                      {gap.manualReason ? (
                        <p className="text-sm text-destructive">{gap.manualReason}</p>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            className="text-xs border rounded px-2 py-1 bg-background"
                            value={sel.supplierType}
                            onChange={(e) => {
                              const next = e.target.value as typeof sel.supplierType
                              setGapSelections((prev) => ({
                                ...prev,
                                [gap.entryId]: {
                                  supplierType: next,
                                  supplyType: sel.supplyType,
                                },
                              }))
                            }}
                            disabled={fixingId === gap.entryId || !!gap.existingBasisAccount}
                          >
                            <option value="eu_business">EU-leverantör</option>
                            <option value="non_eu_business">Utanför EU</option>
                            <option value="swedish_business">Svensk RC</option>
                          </select>
                          <select
                            className="text-xs border rounded px-2 py-1 bg-background"
                            value={sel.supplyType}
                            onChange={(e) =>
                              setGapSelections((prev) => ({
                                ...prev,
                                [gap.entryId]: {
                                  ...sel,
                                  supplyType: e.target.value as typeof sel.supplyType,
                                },
                              }))
                            }
                            disabled={fixingId === gap.entryId || !!gap.existingBasisAccount}
                          >
                            <option value="service">Tjänst</option>
                            <option value="goods">Vara</option>
                          </select>
                          {sel.supplierType === 'non_eu_business' && sel.supplyType === 'goods' ? (
                            <p className="text-sm text-destructive">Varuimport kräver manuell rättelse.</p>
                          ) : (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleFixGap(gap)}
                              disabled={fixingId !== null}
                              className="gap-1.5 h-7"
                            >
                              {fixingId === gap.entryId ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-3 w-3" />
                              )}
                              Korrigera
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* Validation results from Skatteverket */}
        {kontroller.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              Skatteverkets valideringsresultat
            </p>
            {kontroller.map((k, i) => (
              <div
                key={`${k.kod}-${i}`}
                className={`flex items-start gap-2 text-sm rounded-lg p-2.5 ${
                  k.status === 'ERROR'
                    ? 'bg-destructive/5 text-destructive'
                    : 'bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200'
                }`}
              >
                {k.status === 'ERROR' ? (
                  <ShieldAlert className="h-4 w-4 mt-0.5 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                )}
                <div>
                  <span className="font-mono text-xs mr-1.5">{k.kod}</span>
                  {k.beskrivning}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Submitted confirmation */}
        {submitted && (
          <div className="rounded-lg border p-3 space-y-1">
            <p className="text-sm font-medium flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-success" />
              Inlämnad
            </p>
            {submitted.kvittensnummer && (
              <p className="text-xs text-muted-foreground">
                Kvittensnummer: <span className="font-mono">{submitted.kvittensnummer}</span>
              </p>
            )}
            {submitted.tidpunkt && (
              <p className="text-xs text-muted-foreground">
                Tidpunkt: {new Date(submitted.tidpunkt).toLocaleString('sv-SE')}
              </p>
            )}
          </div>
        )}

        {/* Signing link */}
        {signeringslank && (
          <div className="rounded-lg border border-success/30 bg-success/5 p-3 space-y-2">
            <p className="text-sm font-medium">Utkastet är låst och redo att signeras</p>
            <p className="text-xs text-muted-foreground">
              Öppna länken nedan och signera med BankID på Skatteverkets sida.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => window.open(signeringslank, '_blank')}
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Öppna signeringssidan
            </Button>
          </div>
        )}

        {/* Forward-lifecycle buttons */}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            variant="outline"
            size="sm"
            onClick={handleValidate}
            disabled={!hasData || localBlocked || actionLoading !== null}
            className="gap-1.5"
            title={localBlocked ? 'Åtgärda lokala kontrollfel innan validering' : undefined}
          >
            {actionLoading === 'validate' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileCheck className="h-3.5 w-3.5" />
            )}
            Validera
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleSaveDraft}
            disabled={!hasData || localBlocked || actionLoading !== null}
            className="gap-1.5"
            title={localBlocked ? 'Åtgärda lokala kontrollfel innan inlämning' : undefined}
          >
            {actionLoading === 'draft' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            Spara utkast
          </Button>

          <Button
            size="sm"
            onClick={() => handleLock()}
            disabled={!hasData || localBlocked || hasErrors || actionLoading !== null}
            className="gap-1.5"
            title={hasErrors ? 'Kontrollera deklarationen på nytt före låsning' : ''}
          >
            {actionLoading === 'lock' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Lock className="h-3.5 w-3.5" />
            )}
            Lås och signera
          </Button>
        </div>

        {/* Read-only fetches from Skatteverket. */}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleFetchDraft}
            disabled={actionLoading !== null}
            className="gap-1.5 text-muted-foreground"
            title="Hämta sparat utkast från Eget utrymme"
          >
            {actionLoading === 'fetchDraft' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            Hämta utkast
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={handleCheckSubmitted}
            disabled={actionLoading !== null}
            className="gap-1.5 text-muted-foreground"
            title="Kontrollera om en signerad deklaration har lämnats in"
          >
            {actionLoading === 'check' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            Kontrollera inlämning
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={handleFetchDecided}
            disabled={actionLoading !== null}
            className="gap-1.5 text-muted-foreground"
            title="Hämta Skatteverkets beslut för perioden"
          >
            {actionLoading === 'fetchDecided' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Gavel className="h-3.5 w-3.5" />
            )}
            Hämta beslut
          </Button>
        </div>

        {/* Recovery / cleanup buttons. Always visible when connected so
           the user can back out of a locked or stale draft state without
           depending on local UI state surviving a reload. SKV returns
           404/409 if the action isn't applicable; we surface that as an
           error message rather than hiding the button. */}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleUnlock}
            disabled={actionLoading !== null}
            className="gap-1.5 text-muted-foreground"
            title="Lås upp en låst period så att utkastet kan ändras eller raderas"
          >
            {actionLoading === 'unlock' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Unlock className="h-3.5 w-3.5" />
            )}
            Lås upp
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleDeleteDraft}
            disabled={actionLoading !== null}
            className="gap-1.5 text-muted-foreground"
            title="Radera sparat utkast från Skatteverkets Eget utrymme"
          >
            {actionLoading === 'delete' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
            Radera utkast
          </Button>
        </div>

        {/* Disconnect */}
        <div className="pt-2 border-t">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleDisconnect}
            disabled={actionLoading !== null}
            className="gap-1.5 text-muted-foreground hover:text-destructive"
          >
            {actionLoading === 'disconnect' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Link2Off className="h-3.5 w-3.5" />
            )}
            Koppla bort Skatteverket
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
