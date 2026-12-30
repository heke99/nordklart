'use client'

import { readSkv, voucherStatusLabel, type SkvReadError } from '@/lib/skatteverket/read-service'
import { SkattekontoMatchDialog } from '@/components/skattekonto/SkattekontoMatchDialog'
import { useCanWrite } from '@/lib/hooks/use-can-write'
import { SkvReadNotice } from '@/components/skattekonto/SkvReadNotice'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useToast } from '@/components/ui/use-toast'
import { formatCurrency } from '@/lib/utils'
import { formatVoucher } from '@/lib/bookkeeping/voucher-series-resolver'
import {
  Copy,
  ExternalLink,
  FileCheck,
  Landmark,
  Link2,
  RefreshCw,
} from 'lucide-react'
import type {
  SkatteverketSaldoResponse,
  SkattekontoTransactionWithSuggestion,
  StoredSkattekontoTransaction,
} from '@/extensions/general/skatteverket/types'

interface SaldoEnvelope {
  data: SkatteverketSaldoResponse | null
  fetchedAt: string | null
  lastSyncedAt: string | null
}

interface TransaktionerEnvelope {
  data: {
    booked: SkattekontoTransactionWithSuggestion[]
    overdue: StoredSkattekontoTransaction[]
    upcoming: StoredSkattekontoTransaction[]
  }
}

export default function SkattekontoPage() {
  const { toast } = useToast()
  const { canWrite } = useCanWrite()
  const [bucket, setBucket] = useState('booked')
  const [saldo, setSaldo] = useState<SaldoEnvelope | null>(null)
  const [tx, setTx] = useState<TransaktionerEnvelope['data'] | null>(null)
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [bookingId, setBookingId] = useState<string | null>(null)
  const [notConnected, setNotConnected] = useState(false)
  const [saldoIssue, setSaldoIssue] = useState<SkvReadError | null>(null)
  const [txIssue, setTxIssue] = useState<SkvReadError | null>(null)
  const [matchOpenFor, setMatchOpenFor] = useState<StoredSkattekontoTransaction | null>(
    null,
  )
  const [importOpen, setImportOpen] = useState(false)

  const latestRead = useRef(0)
  const reload = useCallback(async () => {
    const readId = ++latestRead.current
    setLoading(true)
    // A disconnected live balance must not hide a manually imported ledger.
    const [balance, entries] = await Promise.all([
      readSkv('skattekonto/saldo'),
      readSkv('skattekonto/transaktioner'),
    ])
    if (readId !== latestRead.current) return
    setNotConnected(balance.error === 'unauthorized')
    setSaldoIssue(balance.error)
    setTxIssue(entries.error)
    setSaldo(balance.data)
    setTx(previous => entries.error === 'unavailable' ? previous : entries.data?.data ?? null)
    setLoading(false)
  }, [])

  useEffect(() => {
    // Defer to the next macrotask so the synchronous setState inside
    // reload does not run directly within the effect body.
    const timer = setTimeout(() => {
      void reload()
    }, 0)
    return () => clearTimeout(timer)
  }, [reload])

  async function syncNow() {
    setSyncing(true)
    try {
      const res = await fetch('/api/extensions/ext/skatteverket/skattekonto/sync', {
        method: 'POST',
      })
      const json = await res.json()
      if (!res.ok) {
        if (res.status === 401) {
          setNotConnected(true)
          setSaldoIssue('unauthorized')
          setSaldo(null)
          return
        }
        throw new Error(json.error || 'Synk misslyckades')
      }
      toast({
        title: 'Skattekonto synkroniserat',
        description: `${json.data.booked} genomförda, ${json.data.upcoming} kommande`,
      })
      await reload()
    } catch (err) {
      toast({
        title: 'Synk misslyckades',
        description: err instanceof Error ? err.message : undefined,
        variant: 'destructive',
      })
    } finally {
      setSyncing(false)
    }
  }

  async function bokfor(id: string) {
    setBookingId(id)
    try {
      const res = await fetch(
        `/api/extensions/ext/skatteverket/skattekonto/transaktioner/${id}/bokfor`,
        { method: 'POST' },
      )
      const json = await res.json()
      if (!res.ok) {
        throw new Error(json.error || 'Bokföring misslyckades')
      }
      toast({
        title: 'Utkast skapat',
        description: 'Granska och bokför verifikatet i Bokföring.',
      })
      // Take the user to the draft so they can review.
      window.location.href = `/bookkeeping/${json.data.entry.id}`
    } catch (err) {
      toast({
        title: 'Kunde inte bokföra',
        description: err instanceof Error ? err.message : undefined,
        variant: 'destructive',
      })
    } finally {
      setBookingId(null)
    }
  }

  async function copyOcr(ocr: string) {
    try {
      await navigator.clipboard.writeText(ocr)
      toast({ title: 'OCR kopierat' })
    } catch {
      toast({ title: 'Kunde inte kopiera OCR', description: 'Markera numret och kopiera det manuellt.', variant: 'destructive' })
    }
  }

  const hasLocalRows =
    (tx?.booked?.length ?? 0) + (tx?.overdue?.length ?? 0) + (tx?.upcoming?.length ?? 0) > 0

  if (notConnected && !hasLocalRows && !txIssue) {
    return (
      <div className="space-y-6">
        <PageHeading />
        <Card>
          <CardContent className="flex flex-col items-center py-12 text-center">
            <Landmark className="mb-4 h-10 w-10 text-muted-foreground/40" />
            <p className="mb-1 font-medium">Skatteverket är inte anslutet</p>
            <p className="mb-4 max-w-md text-sm text-muted-foreground">
              För att se saldo och transaktioner på skattekontot behöver du
              ansluta med BankID i inställningarna — eller importera
              kontoutdraget manuellt från Skatteverkets Mina sidor.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild>
                <Link href="/settings/tax">
                  <ExternalLink className="mr-2 h-4 w-4" />
                  Anslut Skatteverket
                </Link>
              </Button>
              <Button variant="outline" disabled={!canWrite} onClick={() => setImportOpen(true)}>
                Importera kontoutdrag
              </Button>
            </div>
          </CardContent>
        </Card>
        <ManualImportDialog
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onImported={reload}
        />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeading
        right={
          <div className="flex flex-wrap items-center gap-2">
            {!txIssue && <Button variant="outline" disabled={!canWrite} onClick={() => setImportOpen(true)}>
              Importera kontoutdrag
            </Button>}
            {!notConnected && !saldoIssue && !txIssue && (
              <Button onClick={syncNow} disabled={!canWrite || syncing || loading}>
                <RefreshCw className={`mr-2 h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Synkroniserar…' : 'Synkronisera nu'}
              </Button>
            )}
          </div>
        }
      />

      {saldoIssue && <SkvReadNotice issue={saldoIssue} retry={reload} loading={loading} label="Saldo på skattekontot" />}
      {txIssue && txIssue !== saldoIssue && <SkvReadNotice issue={txIssue} retry={reload} loading={loading} label="Skattekontots transaktioner" />}
      {!saldoIssue && !notConnected && <BalanceHero saldo={saldo} loading={loading} onCopyOcr={copyOcr} />}

      <ManualImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={reload}
      />

      <Card>
        <CardHeader>
          <CardTitle>Transaktioner</CardTitle>
        </CardHeader>
        <CardContent>
          {txIssue && hasLocalRows && <p role="status">Visar tidigare hämtade uppgifter. Hämta på nytt innan du matchar eller skapar utkast.</p>}
          {txIssue && !hasLocalRows ? <p>Transaktionslistan är inte tillgänglig.</p> : loading ? <p>Hämtar transaktioner…</p> : <Tabs value={bucket} onValueChange={setBucket}>
            <TabsList aria-label="Skattekontots transaktioner" className="h-auto w-full flex-wrap [&_button]:flex-1">
              <TabsTrigger value="booked">
                Genomförda {tx?.booked ? `(${tx.booked.length})` : ''}
              </TabsTrigger>
              <TabsTrigger value="overdue">
                Förfallna {tx?.overdue ? `(${tx.overdue.length})` : ''}
              </TabsTrigger>
              <TabsTrigger value="upcoming">
                Kommande {tx?.upcoming ? `(${tx.upcoming.length})` : ''}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="booked" className="mt-4">
              <TransactionTable
                rows={tx?.booked ?? []}
                onBokfor={bokfor}
                onMatch={setMatchOpenFor}
                bookingId={bookingId}
                readOnly={!!txIssue || !canWrite}
                emptyText="Inga genomförda transaktioner än."
              />
            </TabsContent>
            <TabsContent value="overdue" className="mt-4">
              <TransactionTable
                rows={tx?.overdue ?? []}
                onBokfor={bokfor}
                onMatch={setMatchOpenFor}
                bookingId={bookingId}
                readOnly={!!txIssue || !canWrite}
                emptyText="Inga förfallna transaktioner."
                showForfallodatum
              />
            </TabsContent>
            <TabsContent value="upcoming" className="mt-4">
              <TransactionTable
                rows={tx?.upcoming ?? []}
                onBokfor={bokfor}
                onMatch={setMatchOpenFor}
                bookingId={bookingId}
                readOnly={!!txIssue || !canWrite}
                emptyText="Inga kommande transaktioner."
                showForfallodatum
              />
            </TabsContent>
          </Tabs>}
        </CardContent>
      </Card>

      <SkattekontoMatchDialog
        key={matchOpenFor?.id}
        row={matchOpenFor}
        open={!!matchOpenFor}
        onClose={() => setMatchOpenFor(null)}
        onMatched={reload}
      />
    </div>
  )
}

function PageHeading({ right }: { right?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
      <div>
        <h1 className="font-serif text-3xl">Skattekonto</h1>
        <p className="text-sm text-muted-foreground">
          Saldo och transaktioner från Skatteverket
        </p>
      </div>
      {right}
    </div>
  )
}

function BalanceHero({
  saldo,
  loading,
  onCopyOcr,
}: {
  saldo: SaldoEnvelope | null
  loading: boolean
  onCopyOcr: (ocr: string) => void
}) {
  if (loading && !saldo?.data) {
    return (
      <Card>
        <CardContent className="py-12 text-sm text-muted-foreground">
          Hämtar saldo…
        </CardContent>
      </Card>
    )
  }

  if (!saldo?.data) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          Inget saldo hämtat ännu — klicka på &quot;Synkronisera nu&quot;.
        </CardContent>
      </Card>
    )
  }

  const { data } = saldo
  const skvNegative = data.saldoSkatteverket < 0
  const kfmNegative = data.saldoKronofogden < 0

  return (
    <Card>
      <CardContent className="space-y-6 pt-6">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              Skatteverket
            </p>
            <p
              className={`font-serif text-4xl tabular-nums ${
                skvNegative ? 'text-destructive' : 'text-foreground'
              }`}
            >
              {formatCurrency(data.saldoSkatteverket)}
            </p>
            {data.rantaSkatteverket !== 0 && (
              <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                Preliminär ränta: {formatCurrency(data.rantaSkatteverket)}
              </p>
            )}
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              Kronofogden
            </p>
            <p
              className={`font-serif text-4xl tabular-nums ${
                kfmNegative ? 'text-destructive' : 'text-foreground'
              }`}
            >
              {formatCurrency(data.saldoKronofogden)}
            </p>
            {data.rantaKronofogden !== 0 && (
              <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                Preliminär ränta: {formatCurrency(data.rantaKronofogden)}
              </p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 border-t pt-4 text-sm sm:grid-cols-3">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              OCR
            </p>
            <p className="flex flex-wrap items-center gap-2 font-medium tabular-nums">
              {data.ocrNummer}
              <button
                onClick={() => onCopyOcr(data.ocrNummer)}
                className="text-muted-foreground hover:text-foreground"
                aria-label="Kopiera OCR"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              Nästa avstämning
            </p>
            <p className="font-medium tabular-nums">{data.nastaAvstamningsdatum}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              Saldo per
            </p>
            <p className="font-medium tabular-nums">
              {new Date(data.senastUppdaterad).toLocaleString('sv-SE')}
            </p>
          </div>
        </div>

        {saldo.lastSyncedAt && (
          <p className="text-xs text-muted-foreground">
            Synkas automatiskt varje natt. Senast synkad{' '}
            <span className="tabular-nums">
              {new Date(saldo.lastSyncedAt).toLocaleString('sv-SE')}
            </span>
            . Skatteverket uppdaterar saldot periodvis — datumet ovan ändras
            inte varje gång du synkroniserar.
          </p>
        )}

        {data.informationstext.length > 0 && (
          <div className="rounded-md border bg-muted/30 p-3">
            <p className="mb-1 text-xs font-medium uppercase tracking-wide">
              Information från Skatteverket
            </p>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {data.informationstext.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function TransactionTable({
  rows,
  onBokfor,
  onMatch,
  bookingId,
  readOnly,
  emptyText,
  showForfallodatum = false,
}: {
  rows: SkattekontoTransactionWithSuggestion[]
  onBokfor: (id: string) => void
  onMatch: (row: StoredSkattekontoTransaction) => void
  bookingId: string | null
  readOnly: boolean
  emptyText: string
  showForfallodatum?: boolean
}) {
  if (rows.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">{emptyText}</p>
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Datum</TableHead>
          {showForfallodatum && <TableHead>Förfallodatum</TableHead>}
          <TableHead>Beskrivning</TableHead>
          <TableHead className="text-right">Belopp</TableHead>
          <TableHead>Status</TableHead>
          <TableHead></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(row => {
          const negative = Number(row.belopp_skatteverket) < 0
          const hasLink = !!row.journal_entry_id
          return (
            <TableRow key={row.id}>
              <TableCell className="tabular-nums">{row.transaktionsdatum}</TableCell>
              {showForfallodatum && (
                <TableCell className="tabular-nums">{row.forfallodatum ?? '–'}</TableCell>
              )}
              <TableCell>
                {row.transaktionstext}
                {!hasLink && row.match_suggestion && (
                  <p className="mt-1 text-xs text-warning">
                    Möjlig dublett av{' '}
                    {row.match_suggestion.voucher_series && row.match_suggestion.voucher_number
                      ? formatVoucher({
                          voucher_series: row.match_suggestion.voucher_series,
                          voucher_number: row.match_suggestion.voucher_number,
                        })
                      : 'utkast'}{' '}
                    ({row.match_suggestion.entry_date})
                  </p>
                )}
              </TableCell>
              <TableCell
                className={`text-right tabular-nums ${negative ? 'text-destructive' : ''}`}
              >
                {formatCurrency(Number(row.belopp_skatteverket))}
              </TableCell>
              <TableCell>
                {hasLink ? (
                  <Badge variant="secondary" className="gap-1">
                    <FileCheck className="h-3 w-3" />
                    {voucherStatusLabel(row)}
                  </Badge>
                ) : row.journal_link_removed_at ? (
                  <Badge variant="outline">{voucherStatusLabel(row)}</Badge>
                ) : row.match_suggestion ? (
                  <Badge variant="outline" className="border-warning text-warning">
                    Möjlig dublett
                  </Badge>
                ) : (
                  <Badge variant="outline">Ej bokförd</Badge>
                )}
              </TableCell>
              <TableCell className="text-right">
                {hasLink ? (
                  <Button asChild variant="ghost" size="sm">
                    <Link href={`/bookkeeping/${row.journal_entry_id}`}>
                      Visa verifikat
                    </Link>
                  </Button>
                ) : (
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={readOnly}
                      onClick={() => onMatch(row)}
                      title="Koppla till befintligt verifikat"
                    >
                      <Link2 className="mr-1 h-3.5 w-3.5" />
                      Matcha
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onBokfor(row.id)}
                      disabled={readOnly || bookingId === row.id}
                    >
                      {bookingId === row.id ? 'Skapar…' : 'Skapa utkast'}
                    </Button>
                  </div>
                )}
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

function ManualImportDialog({
  open,
  onClose,
  onImported,
}: {
  open: boolean
  onClose: () => void
  onImported: () => Promise<void> | void
}) {
  const { toast } = useToast()
  const [content, setContent] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleImport() {
    setSubmitting(true)
    try {
      const res = await fetch('/api/extensions/ext/skatteverket/skattekonto/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      })
      const json = await res.json()
      if (!res.ok) {
        toast({
          title: 'Importen misslyckades',
          description: json.error,
          variant: 'destructive',
        })
        return
      }
      toast({
        title: 'Kontoutdrag importerat',
        description: `${json.data.imported} transaktioner importerade${json.data.duplicates ? `, ${json.data.duplicates} dubbletter hoppades över` : ''}${
          json.data.issues?.length ? ` — ${json.data.issues.length} rader kunde inte tolkas` : ''
        }.`,
      })
      setContent('')
      onClose()
      await onImported()
    } catch {
      toast({ title: 'Importen misslyckades', variant: 'destructive' })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Importera kontoutdrag manuellt</DialogTitle>
          <DialogDescription>
            Kopiera raderna från Skatteverkets Mina sidor (Skattekonto →
            Kontoutdrag) och klistra in här. Formatet är datum, text och
            belopp per rad — dubbletter hoppas över automatiskt.
          </DialogDescription>
        </DialogHeader>
        <textarea
          className="min-h-[200px] w-full rounded-md border border-border bg-background p-3 font-mono text-xs"
          placeholder={'2026-06-12\tInbetalning bokförd 260612\t14 380\n2026-06-14\tMoms feb-mars 2026\t-14 380'}
          value={content}
          onChange={(e) => setContent(e.target.value)}
        />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Avbryt
          </Button>
          <Button onClick={handleImport} disabled={submitting || content.trim().length === 0}>
            {submitting ? 'Importerar…' : 'Importera'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
