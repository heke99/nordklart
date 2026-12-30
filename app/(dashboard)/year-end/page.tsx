import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getActiveCompanyId } from '@/lib/company/context'
import { checkFeatureAccess, NORDKLART_FEATURES } from '@/lib/platform/entitlements'
import { yearEndHref } from '@/lib/year-end/period-selection'
import { YEAR_END_PRODUCT_STEPS, exportPackageLabel, yearEndStatusLabel } from '@/lib/year-end/product'
import { NordklartActionCard, NordklartPageShell, NordklartStatCard } from '@/components/nordklart/NordklartShell'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

export const dynamic = 'force-dynamic'

type YearEndProject = {
  id: string
  fiscal_period_id: string
  period: { name: string; period_start: string; period_end: string } | null
  status: string
  source: string | null
  readiness_score: number | null
  export_package_status: string | null
  next_action: string | null
  updated_at: string
}

// A failed source must not turn a separate, successful count into an error.
function read<T>(request: PromiseLike<T>) {
  return Promise.resolve(request).catch(() => null)
}

function OverviewCard({ label, count, description }: { label: string; count: number | null; description: string }) {
  if (count === null) {
    return (
      <div className="space-y-2">
        <NordklartStatCard label={label} value="Okänt" description="Uppgiften kunde inte hämtas." tone="warning" />
        <form action="/year-end">
          <Button type="submit" variant="outline" aria-label={`Försök igen – ${label}`}>Försök igen</Button>
        </form>
      </div>
    )
  }
  return <NordklartStatCard label={label} value={count} description={description}
    tone={label === 'Avvikelser' ? (count > 0 ? 'warning' : 'success') : 'default'} />
}

export default async function YearEndProductPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const companyId = await getActiveCompanyId(supabase, user.id)
  if (!companyId) redirect('/onboarding?intent=year-end')

  const [featureAccess, projectsRes, checksRes, purchasesRes, deliverablesRes, packagesRes] = await Promise.all([
    checkFeatureAccess(supabase, companyId, NORDKLART_FEATURES.yearEndProjects),
    read(supabase.from('year_end_projects')
      .select('id,fiscal_period_id,period:fiscal_periods(name,period_start,period_end),status,source,readiness_score,export_package_status,next_action,updated_at', { count: 'exact' })
      .eq('company_id', companyId).order('updated_at', { ascending: false }).limit(6)),
    read(supabase.from('year_end_checks').select('id', { count: 'exact', head: true })
      .eq('company_id', companyId).in('status', ['warning', 'error'])),
    read(supabase.from('one_time_purchases')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .eq('purchase_type', 'year_end')
      .in('status', ['paid', 'active', 'fulfilled'])
      .or('access_starts_at.is.null,access_starts_at.lte.now')
      .or('permanent_access.eq.true,access_expires_at.is.null,access_expires_at.gt.now')),
    read(supabase.from('year_end_deliverables').select('id', { count: 'exact', head: true })
      .eq('company_id', companyId).in('status', ['generated', 'approved', 'sent', 'archived'])),
    read(supabase.from('year_end_projects').select('id', { count: 'exact', head: true })
      .eq('company_id', companyId).eq('export_package_status', 'ready')),
  ])

  // A period-bound one-time purchase is intentionally not a company-wide
  // feature row. It still activates the product entry point for that buyer.
  const purchases = purchasesRes?.error ? null : purchasesRes?.count ?? null
  const hasYearEnd = featureAccess.allowed || (purchases ?? 0) > 0
  const featureResolutionFailed = (featureAccess.reason === 'database_error' || purchases === null) && !hasYearEnd
  const projects = (projectsRes?.error ? null : projectsRes?.data ?? null) as unknown as YearEndProject[] | null

  return (
    <NordklartPageShell
      eyebrow="Bokslut"
      title="Bokslut från SIE eller befintlig bokföring"
      description="Starta bokslut från SIE eller befintlig bokföring, gå igenom kontroller, skapa justeringar och bygg ett exportpaket med tydlig historik."
      actions={<Button asChild><Link href={yearEndHref(null, companyId)}>Starta bokslut</Link></Button>}
    >
      <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-5">
        <NordklartStatCard
          label="Tillgång"
          value={featureResolutionFailed ? 'Kunde inte verifieras' : hasYearEnd ? 'Aktiv' : 'Ej aktiv'}
          description={featureResolutionFailed ? 'Ingen planändring krävs. Försök igen om en stund.' : 'Ingår i plan eller separat bokslutsköp.'}
          tone={hasYearEnd ? 'success' : 'warning'}
        />
        <OverviewCard label="Projekt" count={projects ? projectsRes?.count ?? projects.length : null} description="Bokslutsprojekt i företaget." />
        <OverviewCard label="Avvikelser" count={checksRes?.error ? null : checksRes?.count ?? null} description="Kräver kontroll innan låsning." />
        <OverviewCard label="Exportpaket" count={packagesRes?.error ? null : packagesRes?.count ?? null} description="Projekt med färdigt paket." />
        <OverviewCard label="Dokument" count={deliverablesRes?.error ? null : deliverablesRes?.count ?? null} description="Skapade dokument, inklusive tidigare versioner." />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="rounded-3xl border bg-card p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">Aktuella bokslut</h2>
              <p className="mt-1 text-sm text-muted-foreground">Samma flöde används för abonnemang och engångsköp.</p>
            </div>
            <Badge variant={(purchases ?? 0) > 0 ? 'success' : 'secondary'}>{purchases === null ? 'Engångsköp okända' : `${purchases} engångsköp`}</Badge>
          </div>
          <div className="mt-4 space-y-3">
            {projects?.map((project) => (
              <div key={project.id} className="rounded-2xl border bg-background/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="font-medium">{yearEndStatusLabel(project.status)}</div>
                  <Badge variant={project.status === 'completed' || project.status === 'locked' ? 'success' : 'secondary'}>{project.source === 'sie_import' ? 'SIE-import' : project.source === 'existing_bookkeeping' ? 'Befintlig bokföring' : 'Bokslut'}</Badge>
                </div>
                <div className="mt-2 flex flex-wrap gap-4">
                  <Link className="underline" href={yearEndHref(project.fiscal_period_id, companyId)}>
                    Öppna bokslut {project.period ? `${project.period.name} (${project.period.period_start} – ${project.period.period_end})` : ''}
                  </Link>
                  <Link className="underline" href={yearEndHref(project.fiscal_period_id, companyId, true)}>Visa rapporter</Link>
                </div>
                <div className="mt-2 text-sm text-muted-foreground">Kontrollstatus: {project.readiness_score == null ? 'saknas' : `${project.readiness_score}%`} · Exportpaket: {exportPackageLabel(project.export_package_status)}</div>
                <div className="mt-1 text-xs text-muted-foreground">Nästa steg: {project.next_action ?? 'kör kontroller'}</div>
              </div>
            ))}
            {projects === null ? <p role="alert">Projektlistan kunde inte hämtas.</p> : projects.length === 0 ? <p className="text-sm text-muted-foreground">Inga bokslutsprojekt ännu. Starta med SIE-import eller befintlig bokföring.</p> : null}
          </div>
        </section>

        <section className="rounded-3xl border bg-card p-5 shadow-sm">
          <h2 className="text-xl font-semibold">Flöde</h2>
          <ol className="mt-4 space-y-3">
            {YEAR_END_PRODUCT_STEPS.map((step, index) => (
              <li key={step.key} className="flex gap-3 rounded-2xl border bg-background/70 p-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">{index + 1}</span>
                <span>
                  <span className="block font-semibold">{step.label}</span>
                  <span className="text-sm text-muted-foreground">{step.description}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <NordklartActionCard meta="SIE" title="Starta från SIE" description="Engångsköp kan börja med SIE-import och sedan köra samma bokslutskontroller som abonnemangskunder.">
          <Button asChild size="sm" variant="secondary"><Link href="/import?mode=sie">Importera SIE</Link></Button>
        </NordklartActionCard>
        <NordklartActionCard meta="Rapportpaket" title="Bygg exportpaket" description="Resultat, balans, bokslutsbilagor och underlag ska skapas från låst och spårbar data.">
          <Button asChild size="sm" variant="secondary"><Link href={yearEndHref(null, companyId, true)}>Visa rapporter</Link></Button>
        </NordklartActionCard>
        <NordklartActionCard meta="Bokslutsköp" title="Bokslut utan månadsabonnemang" description="Kunden kan köpa bokslut separat och ändå få samma kontroller, rapporter och exportpaket.">
          <Button asChild size="sm" variant="secondary"><Link href="/settings/billing">Hantera plan</Link></Button>
        </NordklartActionCard>
      </div>
    </NordklartPageShell>
  )
}
