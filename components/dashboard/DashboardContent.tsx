'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Card, CardContent } from '@/components/ui/card'
import { cn, formatCurrency } from '@/lib/utils'
import { UpcomingDeadlinesWidget } from '@/components/deadlines/UpcomingDeadlinesWidget'
import { TaxTodoWidget } from '@/components/deadlines/TaxTodoWidget'
import AttGoraSection from '@/components/dashboard/AttGoraSection'
import QuickStartPanel from '@/components/dashboard/QuickStartPanel'
import {
  Receipt,
  ArrowLeftRight,
  ChevronRight,
  CheckCircle2,
  Clock,
  ArrowRight,
  MessageCircle,
} from 'lucide-react'
import type { Deadline, OnboardingProgress } from '@/types'
import type { SuggestedMatch, WorklistCounts } from '@/lib/worklist/types'
import { getBranding } from '@/lib/branding/service'
import { useCompanyOptional } from '@/contexts/CompanyContext'
import { useCanWrite } from '@/lib/hooks/use-can-write'

interface DashboardContentProps {
  companyId: string
  summary: {
    ytd: { income: number; expenses: number; net: number }
    mtd: { income: number; expenses: number; net: number }
    /** Active fiscal year start (R15) — YTD follows the räkenskapsår. */
    fiscalYearStart?: string | null
    /** Per-KPI load errors (R20): shown as errors, never rendered as 0 kr. */
    dataErrors?: { result?: string; invoices?: string; bank?: string }
    unpaidInvoicesCount: number
    unpaidInvoicesTotal: number
    overdueInvoicesTotal: number
    overdueInvoicesCount: number
    bankBalance: number | null
    /** Balance freshness (R19). */
    bankBalanceStale?: boolean
    bankBalanceAsOf?: string | null
    expiringBankConnections?: { id: string; bank_name: string; days_left: number }[]
    deadlines: Deadline[]
    staleUncategorizedCount: number
  }
  worklist: WorklistCounts
  suggestedMatches: SuggestedMatch[]
  onboardingProgress?: OnboardingProgress
  agentBuilt?: boolean
  isEmptyWorkspace?: boolean
  /** @deprecated use isEmptyWorkspace. Kept so older callers do not become a hidden gate. */
  isNewWorkspace?: boolean
}

export default function DashboardContent({
  companyId,
  summary,
  worklist,
  suggestedMatches,
  agentBuilt = true,
  isEmptyWorkspace = false,
  isNewWorkspace = false,
}: DashboardContentProps) {
  const t = useTranslations('dashboard')
  const { canWrite } = useCanWrite()
  const company = useCompanyOptional()

  const formatLargeNumber = (amount: number) => {
    return new Intl.NumberFormat('sv-SE', {
      style: 'decimal',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(amount)
  }

  // One number, one source: the worklist total plus expiring bank connections
  // (dashboard-only, not a lib/worklist category). Must match AttGoraSection's
  // header so the tile and the section never disagree.
  const todoCount = worklist.total + (summary.expiringBankConnections?.length ?? 0)

  const slim = getBranding().navDensity === 'slim'
  const showEmptyWorkspacePanel = isEmptyWorkspace || isNewWorkspace

  // Pick the single most-urgent next action so the launchpad surfaces one
  // unambiguous CTA. Order matches the friction we actually want to remove
  // first: stale → overdue → uncategorized → unpaid → all clear.
  const nextBestAction = (() => {
    if (summary.staleUncategorizedCount > 0) {
      return {
        href: '/transactions',
        title: 'Gamla transaktioner väntar',
        body: `${summary.staleUncategorizedCount} transaktion${summary.staleUncategorizedCount === 1 ? '' : 'er'} äldre än 14 dagar saknar bokföring.`,
        cta: 'Bokför nu',
        tone: 'destructive' as const,
        icon: Clock,
      }
    }
    if (!summary.dataErrors?.invoices && summary.overdueInvoicesCount > 0) {
      return {
        href: '/invoices?status=unpaid',
        title: 'Förfallna fakturor',
        body: `${summary.overdueInvoicesCount} st · ${formatCurrency(summary.overdueInvoicesTotal)}`,
        cta: 'Gå till fakturor',
        tone: 'destructive' as const,
        icon: Receipt,
      }
    }
    if (worklist.counts.book_transaction > 0) {
      const n = worklist.counts.book_transaction
      return {
        href: '/transactions',
        title: 'Transaktioner att bokföra',
        body: `${n} obokförd${n === 1 ? '' : 'a'} transaktion${n === 1 ? '' : 'er'}.`,
        cta: 'Bokför nu',
        tone: 'primary' as const,
        icon: ArrowLeftRight,
      }
    }
    if (!summary.dataErrors?.invoices && summary.unpaidInvoicesCount > 0) {
      return {
        href: '/invoices?status=unpaid',
        title: 'Obetalda fakturor',
        body: `${summary.unpaidInvoicesCount} st · ${formatCurrency(summary.unpaidInvoicesTotal)}`,
        cta: 'Visa fakturor',
        tone: 'primary' as const,
        icon: Receipt,
      }
    }
    // The all-clear CTA is a mutation ("create invoice") — viewers get a
    // read-only destination instead so the dashboard never advertises an
    // action their role cannot perform.
    if (!canWrite) {
      return {
        href: '/reports',
        title: 'Allt är ikapp',
        body: 'Inga obokförda transaktioner och inga obetalda fakturor.',
        cta: 'Visa rapporter',
        tone: 'neutral' as const,
        icon: CheckCircle2,
      }
    }
    return {
      href: '/invoices/new',
      title: 'Allt är ikapp',
      body: 'Inga obokförda transaktioner och inga obetalda fakturor. Skicka nästa faktura?',
      cta: 'Skapa faktura',
      tone: 'neutral' as const,
      icon: CheckCircle2,
    }
  })()

  return (
    <div className="stagger-enter space-y-8">
      {showEmptyWorkspacePanel ? <QuickStartPanel companyId={companyId} /> : null}
      {showEmptyWorkspacePanel ? null : !agentBuilt && company?.aiAvailable && !company.isSandbox && canWrite ? (
        /* Build-assistant hero — shown until the company has a verified
           agent_profile. Takes the hero slot so existing/migrated users get a
           clear prompt instead of a full-screen onboarding takeover. */
        <section>
          <Link prefetch={false} href="/onboarding/agent" className="block group">
            <Card className="transition-colors hover:border-primary/50">
              <CardContent className="p-6 flex items-center gap-5">
                <div className="flex-shrink-0 h-10 w-10 rounded-lg flex items-center justify-center bg-foreground text-background">
                  <MessageCircle className="h-5 w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-display text-xl leading-tight">Lägg till bokföringsassistent</p>
                  </div>
                  <p className="text-sm text-muted-foreground mt-1">
                    Det är valfritt. När du vill kan en assistent hjälpa till med förslag och återkommande bokföring.
                  </p>
                </div>
                <div className="hidden sm:flex items-center gap-1.5 text-sm font-medium text-foreground group-hover:translate-x-0.5 transition-transform">
                  <span>Valfritt</span>
                  <ArrowRight className="h-4 w-4" />
                </div>
              </CardContent>
            </Card>
          </Link>
        </section>
      ) : slim ? (
        /* Next best action — single hero card */
        <section>
          <Link prefetch={false} href={nextBestAction.href} className="block group">
            <Card className={cn(
              'transition-colors',
              nextBestAction.tone === 'destructive' && 'border-destructive/30 hover:bg-destructive/[0.03]',
              nextBestAction.tone === 'primary' && 'hover:border-primary/50',
              nextBestAction.tone === 'neutral' && 'hover:border-primary/30',
            )}>
              <CardContent className="p-6 flex items-center gap-5">
                <div className={cn(
                  'flex-shrink-0 h-10 w-10 rounded-lg flex items-center justify-center',
                  nextBestAction.tone === 'destructive' && 'bg-destructive/10 text-destructive',
                  nextBestAction.tone === 'primary' && 'bg-secondary text-foreground',
                  nextBestAction.tone === 'neutral' && 'bg-secondary text-foreground',
                )}>
                  <nextBestAction.icon className="h-5 w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-display text-xl leading-tight">{nextBestAction.title}</p>
                  <p className="text-sm text-muted-foreground mt-1">{nextBestAction.body}</p>
                </div>
                <div className="flex items-center gap-1.5 text-sm font-medium text-foreground group-hover:translate-x-0.5 transition-transform">
                  <span>{nextBestAction.cta}</span>
                  <ArrowRight className="h-4 w-4" />
                </div>
              </CardContent>
            </Card>
          </Link>
        </section>
      ) : null}

      {/* Key metrics — 4 compact cards */}
      <section>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground mb-2">{t('result')}</p>
              {summary.dataErrors?.result ? (
                <p className="text-sm font-medium text-destructive" role="alert">
                  {summary.dataErrors.result}
                </p>
              ) : (
                <>
                  <p className={cn(
                    'font-display text-xl font-medium tabular-nums leading-tight',
                    summary.mtd.net >= 0 ? 'text-success' : 'text-destructive'
                  )}>
                    {formatLargeNumber(summary.mtd.net)}
                    <span className="text-sm ml-0.5 text-muted-foreground font-normal">kr</span>
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {formatCurrency(summary.ytd.net)} {t('this_year_short')}
                  </p>
                </>
              )}
            </CardContent>
          </Card>

          <Link prefetch={false} href="/invoices?status=unpaid">
            <Card className="h-full hover:border-primary/50 transition-colors cursor-pointer">
              <CardContent className="p-4">
                <div className="flex items-start justify-between">
                  <p className="text-xs text-muted-foreground mb-2">{t('to_be_paid')}</p>
                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50" />
                </div>
                {summary.dataErrors?.invoices ? (
                  <p className="text-sm font-medium text-destructive" role="alert">
                    {summary.dataErrors.invoices}
                  </p>
                ) : (
                  <>
                    <p className="font-display text-xl font-medium tabular-nums leading-tight">
                      {summary.unpaidInvoicesCount}
                      {t('units') && <span className="text-sm ml-0.5 text-muted-foreground font-normal">{t('units')}</span>}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {formatCurrency(summary.unpaidInvoicesTotal)}
                    </p>
                  </>
                )}
              </CardContent>
            </Card>
          </Link>

          {summary.dataErrors?.bank ? (
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground mb-2">{t('bank_balance')}</p>
                <p className="text-sm font-medium text-destructive" role="alert">
                  {summary.dataErrors.bank}
                </p>
              </CardContent>
            </Card>
          ) : summary.bankBalance !== null ? (
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground mb-2">{t('bank_balance')}</p>
                <p className="font-display text-xl font-medium tabular-nums leading-tight">
                  {formatLargeNumber(summary.bankBalance)}
                  <span className="text-sm ml-0.5 text-muted-foreground font-normal">kr</span>
                </p>
                {summary.bankBalanceStale && summary.bankBalanceAsOf ? (
                  <p className="text-xs text-warning-foreground mt-1">
                    Cachelagrat saldo från {new Date(summary.bankBalanceAsOf).toLocaleDateString('sv-SE')} — synka banken för aktuellt saldo
                  </p>
                ) : !summary.bankBalanceAsOf ? (
                  <p className="text-xs text-warning-foreground mt-1">
                    Saldots uppdateringstid saknas. Synka banken för aktuellt saldo.
                  </p>
                ) : null}
              </CardContent>
            </Card>
          ) : (
            <Link prefetch={false} href="/bank-automation">
              <Card className="h-full hover:border-primary/50 transition-colors cursor-pointer">
                <CardContent className="p-4">
                  <div className="flex items-start justify-between">
                    <p className="text-xs text-muted-foreground mb-2">{t('bank_balance')}</p>
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50" />
                  </div>
                  <p className="text-sm font-medium text-primary">Valfritt: koppla bank</p>
                </CardContent>
              </Card>
            </Link>
          )}

          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground mb-2">{t('todo')}</p>
              <div role="status" aria-live="polite">
                {todoCount > 0 ? (
                  <p className="font-display text-xl font-medium tabular-nums leading-tight text-warning-foreground">
                    {todoCount}
                    {t('units') && <span className="text-sm ml-0.5 text-muted-foreground font-normal">{t('units')}</span>}
                  </p>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-success" />
                    <p className="text-sm font-medium text-success">{t('all_done')}</p>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Att göra — the unified worklist. One section, every actionable item,
          same counts as the sidebar badges (lib/worklist). */}
      <AttGoraSection
        worklist={worklist}
        suggestedMatches={suggestedMatches}
        expiringBankConnections={summary.expiringBankConnections}
        staleUncategorizedCount={summary.staleUncategorizedCount}
      />

      {/* Result — revenue / expenses (always visible) */}
      <section>
        <div className="grid md:grid-cols-2 gap-4">
          <Card>
            <CardContent className="p-6">
              <p className="text-sm text-muted-foreground mb-3">{t('revenue')}</p>
              <p className="font-display text-2xl font-medium tabular-nums leading-tight">
                {formatLargeNumber(summary.mtd.income)}
                <span className="text-base ml-1 text-muted-foreground font-normal">kr</span>
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">{t('this_month')}</p>
              <div className="mt-4 pt-3 border-t border-border/30 flex items-baseline justify-between">
                <p className="text-xs text-muted-foreground">{t('this_year_block')}</p>
                <p className="text-sm font-medium tabular-nums">{formatCurrency(summary.ytd.income)}</p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-6">
              <p className="text-sm text-muted-foreground mb-3">{t('expenses')}</p>
              <p className="font-display text-2xl font-medium tabular-nums leading-tight">
                {formatLargeNumber(summary.mtd.expenses)}
                <span className="text-base ml-1 text-muted-foreground font-normal">kr</span>
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">{t('this_month')}</p>
              <div className="mt-4 pt-3 border-t border-border/30 flex items-baseline justify-between">
                <p className="text-xs text-muted-foreground">{t('this_year_block')}</p>
                <p className="text-sm font-medium tabular-nums">{formatCurrency(summary.ytd.expenses)}</p>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Upcoming deadlines */}
      {summary.deadlines && summary.deadlines.length > 0 && (
        <section>
          <UpcomingDeadlinesWidget deadlines={summary.deadlines} maxItems={8} />
        </section>
      )}

      {/* Tax todo */}
      {summary.deadlines?.some(d => d.deadline_type === 'tax' && !d.is_completed) && (
        <section>
          <TaxTodoWidget deadlines={summary.deadlines} />
        </section>
      )}
    </div>
  )
}
