import { parseVatControls } from '@/lib/skatteverket/vat-controls'
import { REVIEW_EU_MESSAGE } from '@/lib/vat/triangulation'
import { reconciledAgi } from '@/lib/salary/agi/payment'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { VatPeriodType } from '@/types'
import { calculateVatDeclaration, resolvePeriodDates } from '@/lib/reports/vat-declaration'
import { runVatDeclarationChecks } from '@/lib/reports/vat-declaration-checks'
import { rutorToMomsuppgift, formatRedovisare, formatRedovisningsperiod } from './mappers'
import type { SkatteverketMomsuppgift } from '../types'

/**
 * Request-free Skatteverket declaration prep.
 *
 * These functions are the single source of truth for what gets filed to
 * Skatteverket. They are shared by the HTTP route handlers
 * (parseDeclarationRequest / loadAGIXml) and the commit-side services
 * (commitSubmitVatDeclaration / commitSubmitAgi) so the numbers and XML
 * computed at preview time match exactly what is filed at commit time.
 *
 * Compliance-critical: drift between the two paths would mean different
 * figures filed to SKV than the user reviewed. Keep these the only place that
 * computes momsuppgift / loads AGI XML.
 */

export interface VatDeclarationPrep {
  redovisare: string
  redovisningsperiod: string
  draftFingerprint: string
  momsuppgift: SkatteverketMomsuppgift
}

export interface AgiUnderlagPrep {
  arbetsgivare: string
  period: string // YYYYMM
  salaryRunId: string
  xml: string
  periodYear: number
  periodMonth: number
}

/**
 * Resolve a company's 12-digit "redovisare" string from company_settings.
 * Shared by the VAT and AGI paths and by the status tools that only need the
 * identifier (no momsuppgift / XML compute).
 */
export async function resolveRedovisare(
  supabase: SupabaseClient,
  companyId: string,
): Promise<string> {
  const { data: settings } = await supabase
    .from('company_settings')
    .select('org_number, entity_type')
    .eq('company_id', companyId)
    .single()

  if (!settings?.org_number) {
    throw new Error('Organisationsnummer saknas i företagsinställningar')
  }

  return formatRedovisare(settings.org_number, settings.entity_type)
}

export class VatPeriodConflict extends Error {}

interface VatInput {
  periodType: VatPeriodType
  year: number
  period: number
  fiscalPeriodId?: string
}

function validateVatPeriod(input: VatInput) {
  const { periodType, year, period, fiscalPeriodId } = input
  const maxPeriod = periodType === 'monthly' ? 12 : periodType === 'quarterly' ? 4 : periodType === 'yearly' ? 1 : 0
  if (!Number.isInteger(year) || year < 2000 || year > 2100 ||
      !Number.isInteger(period) || period < 1 || period > maxPeriod) {
    throw new VatPeriodConflict('Kontrollera år och redovisningsperiod.')
  }
  if (periodType === 'yearly' && (typeof fiscalPeriodId !== 'string' || !fiscalPeriodId.trim())) {
    throw new VatPeriodConflict('Välj räkenskapsår innan du fortsätter med årsmomsen.')
  }
}

function reportingMonth(end: string, year: number) {
  if (end.slice(0, 4) !== String(year)) {
    throw new VatPeriodConflict('Ange det år då räkenskapsåret avslutas.')
  }
  return end.slice(0, 7).replace('-', '')
}

export async function vatStatusPeriod(supabase: SupabaseClient, companyId: string, input: VatInput) {
  validateVatPeriod(input)
  const { periodType, year, period, fiscalPeriodId } = input
  const { end } = await resolvePeriodDates(supabase, companyId, periodType, year, period, fiscalPeriodId)
  return reportingMonth(end, year)
}

async function prepareVat(supabase: SupabaseClient, companyId: string, input: VatInput) {
  validateVatPeriod(input)
  const { periodType, year, period, fiscalPeriodId } = input
  const declaration = await calculateVatDeclaration(
    supabase, companyId, periodType, year, period, 'accrual', { fiscalPeriodId },
  )
  const review = declaration.reconciliation.eu_accounts_to_review
  if (review?.length) {
    throw new VatPeriodConflict(`Konto ${review.join(', ')}. ${REVIEW_EU_MESSAGE}`)
  }
  const redovisningsperiod = reportingMonth(declaration.period.end, year)
  const momsuppgift = rutorToMomsuppgift(declaration.rutor)
  const draftFingerprint = await declarationFingerprint(JSON.stringify([
    companyId, periodType, declaration.period.start, declaration.period.end, momsuppgift,
  ]))
  return { declaration, redovisningsperiod, draftFingerprint, momsuppgift }
}

export async function buildMomsuppgift(
  supabase: SupabaseClient,
  companyId: string,
  input: VatInput,
): Promise<VatDeclarationPrep> {
  const redovisare = await resolveRedovisare(supabase, companyId)
  const { draftFingerprint, momsuppgift, redovisningsperiod } = await prepareVat(supabase, companyId, input)
  return { redovisare, redovisningsperiod, momsuppgift, draftFingerprint }
}

/**
 * Lock-time guard: a momsdeklaration must not be locked for signing while it
 * demonstrably disagrees with the general ledger or fails the local SKV
 * pre-flight checks. Returns blockers the caller must surface; an empty array
 * means the declaration is clear to lock. The caller may allow an explicit
 * force-override (the user takes responsibility) but never a silent lock.
 */
export async function checkVatDeclarationLockBlockers(
  supabase: SupabaseClient,
  companyId: string,
  input: VatInput & { redovisningsperiod: string; redovisare: string; saved: string | null | undefined },
): Promise<Array<{ code: string; message: string }>> {
  const { declaration, redovisningsperiod, draftFingerprint } = await prepareVat(supabase, companyId, input)
  if (input.redovisningsperiod !== redovisningsperiod) {
    throw new VatPeriodConflict('Utkastets redovisningsperiod skiljer sig från rapportens.')
  }

  let saved
  try { saved = JSON.parse(input.saved || 'null') } catch { saved = null }
  if (saved?.status !== 'draft_saved' || saved.draftFingerprint !== draftFingerprint ||
      saved.redovisningsperiod !== redovisningsperiod || saved.redovisare !== input.redovisare ||
      input.redovisare !== await resolveRedovisare(supabase, companyId)) {
    throw new VatPeriodConflict('Hämta rapporten på nytt, kontrollera beloppen och spara ett aktuellt utkast före låsning.')
  }

  // The local override only concerns ledger checks. It must not bypass
  // a rejected draft or a legacy draft with no recorded SKV check.
  const controls = parseVatControls({ kontrollResultat: saved.kontrollresultat })
  if (!controls || controls.status === 'ERROR') {
    throw new VatPeriodConflict('Skatteverkets kontrollresultat saknas eller innehåller fel. Kontrollera deklarationen och spara ett nytt utkast före låsning.')
  }

  const blockers: Array<{ code: string; message: string }> = []

  for (const finding of runVatDeclarationChecks(declaration.rutor)) {
    if (finding.status === 'ERROR') {
      blockers.push({ code: finding.code, message: finding.message })
    }
  }

  if (!declaration.reconciliation.rutor_match_gl) {
    const accounts = declaration.reconciliation.unmapped_accounts
      .map((a) => `${a.account} (${a.balance.toFixed(2)} kr)`)
      .join(', ')
    blockers.push({
      code: 'GL_RECONCILIATION_MISMATCH',
      message:
        `Momsdeklarationen stämmer inte mot huvudboken: momskonton utanför ` +
        `deklarationens kontomappning har saldo under perioden — ${accounts}. ` +
        `Flytta beloppen till rätt momskonto eller dokumentera avvikelsen innan låsning.`,
    })
  }

  return blockers
}

/**
 * Load the AGI XML for a salary run from agi_declarations.xml_content
 * (built by app/api/salary/runs/[id]/agi/xml/route.ts via generateAGIXml),
 * alongside the formatted arbetsgivare/period strings used downstream by the
 * granskningsunderlag and kvittenser calls.
 *
 * Body lifted verbatim from the former loadAGIXml — including the salary-run
 * status guard (per BFL 5 kap and SFL 26 kap, AGI must reflect finalised
 * payroll data; submitting from a draft/cancelled run would emit incorrect
 * figures and require a costly rättelse).
 */
export async function buildAgiUnderlag(
  supabase: SupabaseClient,
  companyId: string,
  salaryRunId: string,
): Promise<AgiUnderlagPrep> {
  if (!salaryRunId) {
    throw new Error('Saknar obligatoriskt fält: salaryRunId')
  }

  const { data: run, error: runError } = await supabase
    .from('salary_runs')
    .select('status, payment_date')
    .eq('id', salaryRunId)
    .eq('company_id', companyId)
    .single()

  if (runError || !run) {
    throw new Error('Lönekörning hittades inte')
  }

  if (!['review', 'approved', 'paid', 'booked'].includes(run.status)) {
    throw new Error('AGI kan bara skickas till Skatteverket efter granskning')
  }

  const arbetsgivare = await resolveRedovisare(supabase, companyId)

  // Use the most recent agi_declarations row for this salary run — covers
  // both new declarations and corrections (which overwrite xml_content
  // in place per the existing /api/salary/runs/[id]/agi/xml route).
  const { data: declaration, error: declarationError } = await supabase
    .from('agi_declarations')
    .select('xml_content, period_year, period_month, status, salary_run_id, employee_count, is_correction, total_tax, total_avgifter')
    .eq('company_id', companyId)
    .eq('salary_run_id', salaryRunId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (declarationError || !declaration?.xml_content) {
    throw new Error(
      'AGI-XML saknas. Generera AGI-filen från lönekörningen först (Lön → AGI → Generera).',
    )
  }

  const period = formatRedovisningsperiod('monthly', declaration.period_year, declaration.period_month)
  if (run.payment_date?.slice(0, 7).replace('-', '') !== period) {
    throw new AgiConflict()
  }
  const employers = [...String(declaration.xml_content).matchAll(/<gem:AgRegistreradId faltkod="201">(\d+)<\/gem:AgRegistreradId>/g)]
  if (!['generated', 'exported'].includes(declaration.status)
      || !employers.length || employers.some(m => m[1] !== arbetsgivare)
      || !await reconciledAgi(supabase, companyId, run.payment_date.slice(0, 7), declaration)) {
    throw new AgiConflict()
  }

  return {
    arbetsgivare,
    period,
    salaryRunId,
    xml: declaration.xml_content,
    periodYear: declaration.period_year,
    periodMonth: declaration.period_month,
  }
}


export class AgiConflict extends Error {
  constructor() {
    super('AGI kan inte användas. Kontrollera status, arbetsgivare och alla lönekörningar i utbetalningsmånaden.')
  }
}

// Bind a later signing request to the exact XML previously sent for review.
// Store only a fingerprint in extension settings, never payroll XML.
export const agiFingerprint = declarationFingerprint

async function declarationFingerprint(content: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function checkAgiSubmission(
  db: SupabaseClient, companyId: string, saved: string | null | undefined,
  expected: { period?: string; arbetsgivare?: string; inlamningId?: number; salaryRunId?: string },
) {
  if (!saved) throw new AgiConflict()
  let previous
  try { previous = JSON.parse(saved) } catch { throw new AgiConflict() }
  if (!previous?.salaryRunId || !previous.inlamningId ||
      Object.entries(expected).some(([key, value]) => value !== undefined && previous[key] !== value)) {
    throw new AgiConflict()
  }
  const current = await buildAgiUnderlag(db, companyId, previous.salaryRunId)
  if (current.period !== previous.period || current.arbetsgivare !== previous.arbetsgivare ||
      await agiFingerprint(current.xml) !== previous.xmlFingerprint) throw new AgiConflict()
  return { salaryRunId: current.salaryRunId, inlamningId: previous.inlamningId, xmlFingerprint: previous.xmlFingerprint }
}
