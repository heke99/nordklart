/**
 * Go-live readiness registry.
 *
 * Computes, per external integration, whether the deployment is production
 * ready, sandbox ready, technically prepared but awaiting an external
 * agreement, not configured, or misconfigured — purely from environment
 * configuration. Pure function over an env record so it is unit-testable
 * and safe to call from the platform UI and /api/health/deep.
 *
 * Statuses:
 *   production_ready   — full production configuration present
 *   sandbox_ready      — test/sandbox mode works end to end
 *   requires_agreement — code is ready; an external agreement/certificate
 *                        must be signed before credentials exist
 *   not_configured     — optional integration, nothing set
 *   misconfigured      — partial configuration (some required vars missing)
 *   blocked            — explicitly disabled via kill switch
 */

import { stripeCheckoutMode } from '@/lib/billing/stripe-config'
import { evaluateSkvSysorgEnv } from '@/lib/skatteverket/sysorg/config'

export type IntegrationReadinessStatus =
  | 'production_ready'
  | 'sandbox_ready'
  | 'requires_agreement'
  | 'not_configured'
  | 'misconfigured'
  | 'blocked'

export type IntegrationResponsible = 'superadmin' | 'company' | 'agency'

export interface IntegrationReadinessEntry {
  id: string
  name: string
  /** Who acts to change the status. */
  responsible: IntegrationResponsible
  status: IntegrationReadinessStatus
  message_sv: string
  missingEnvVars: string[]
  docsPath: string | null
}

export const READINESS_STATUS_LABELS_SV: Record<IntegrationReadinessStatus, string> = {
  production_ready: 'Produktionsklar',
  sandbox_ready: 'Sandbox-klar',
  requires_agreement: 'Kräver externt avtal',
  not_configured: 'Ej konfigurerad',
  misconfigured: 'Felkonfigurerad',
  blocked: 'Blockerad',
}

type Env = Record<string, string | undefined>

function present(env: Env, key: string): boolean {
  return !!env[key] && env[key]!.trim().length > 0
}

function missing(env: Env, keys: string[]): string[] {
  return keys.filter((k) => !present(env, k))
}

/**
 * Group check: all present → ok; none → empty; some → the missing ones.
 * Returns { state: 'all' | 'none' | 'partial', missing }.
 */
function groupState(env: Env, keys: string[]): { state: 'all' | 'none' | 'partial'; missing: string[] } {
  const miss = missing(env, keys)
  if (miss.length === 0) return { state: 'all', missing: [] }
  if (miss.length === keys.length) return { state: 'none', missing: miss }
  return { state: 'partial', missing: miss }
}

export function computeIntegrationReadiness(env: Env = process.env): IntegrationReadinessEntry[] {
  const entries: IntegrationReadinessEntry[] = []

  // ── BankID (via TIC Identity) ──────────────────────────────────────────────
  {
    const hasTic = present(env, 'TIC_IDENTITY_API_KEY')
    const mode = env.BANKID_PROVIDER_MODE
    let status: IntegrationReadinessStatus
    let message = ''
    if (hasTic && mode !== 'test' && mode !== 'mock') {
      status = 'production_ready'
      message = 'TIC Identity är konfigurerat i produktionsläge.'
    } else if (hasTic) {
      status = 'sandbox_ready'
      message = 'TIC Identity kör mot BankID:s testmiljö (BANKID_PROVIDER_MODE).'
    } else if (mode === 'mock') {
      status = 'sandbox_ready'
      message = 'Mock-providern är aktiv — signering fungerar för test/demo.'
    } else {
      status = 'requires_agreement'
      message = 'BankID i produktion kräver avtal med en identitetsleverantör (t.ex. TIC Identity). Sätt TIC_IDENTITY_API_KEY.'
    }
    entries.push({
      id: 'bankid', name: 'BankID (signering & samtycken)', responsible: 'superadmin',
      status, message_sv: message,
      missingEnvVars: hasTic ? [] : ['TIC_IDENTITY_API_KEY'],
      docsPath: '/settings/bankid',
    })
  }

  // ── Skatteverket, per-user BankID OAuth (the live track) ──────────────────
  //
  // This is what every UI flow uses: the user authorises with BankID and
  // Nordklart acts in their name. It does NOT file anything by itself — the
  // irreversible step happens in the user's browser at Skatteverket.
  {
    const keys = ['SKATTEVERKET_OAUTH2_CLIENT_ID', 'SKATTEVERKET_OAUTH2_CLIENT_SECRET', 'SKATTEVERKET_APIGW_CLIENT_ID', 'SKATTEVERKET_APIGW_CLIENT_SECRET', 'SKATTEVERKET_TOKEN_ENCRYPTION_KEY']
    const g = groupState(env, keys)
    let status: IntegrationReadinessStatus
    let message = ''
    if (env.SKATTEVERKET_DISABLED === 'true') {
      status = 'blocked'
      message = 'Avstängd via SKATTEVERKET_DISABLED.'
    } else if (g.state === 'all') {
      const prod = env.SKATTEVERKET_ENV === 'production' || env.SKATTEVERKET_ENV === 'prod'
      status = prod ? 'production_ready' : 'sandbox_ready'
      message = prod ? 'Fullständiga produktionsuppgifter finns.' : 'Konfigurerad mot Skatteverkets testmiljö.'
    } else if (g.state === 'none') {
      status = 'requires_agreement'
      message = 'API-uppgifter utfärdas i Skatteverkets API-portal efter ansökan. Manuell inlämning via Mina sidor fungerar alltid.'
    } else {
      status = 'misconfigured'
      message = `Ofullständig konfiguration — saknar ${g.missing.join(', ')}.`
    }
    entries.push({
      id: 'skatteverket', name: 'Skatteverket (moms/AGI/skattekonto, BankID)', responsible: 'superadmin',
      status, message_sv: message, missingEnvVars: g.missing, docsPath: '/skatteverket',
    })
  }

  // ── Skatteverket, systemorganisation (maskinell inlämning) ────────────────
  //
  // A separate track with its own credentials: client_credentials over mTLS
  // with an organisation certificate. It is the only path that can file
  // without a human in a browser, so an operator has to be able to see whether
  // it is actually usable — and the answer must come from the SAME requirement
  // list the token call enforces, not a shorter copy of it.
  {
    const sysorg = evaluateSkvSysorgEnv(env)
    let status: IntegrationReadinessStatus
    let message = ''
    if (!sysorg.enabled && !sysorg.complete) {
      status = 'requires_agreement'
      message = 'Maskinell inlämning kräver organisationscertifikat (utfärdas av Expisoft) och Skatteverkets godkännande. Tills dess sker inlämning via BankID-spåret och Mina sidor.'
    } else if (!sysorg.complete) {
      status = 'misconfigured'
      message = `Påslagen men ofullständig — saknar ${sysorg.missing.join(', ')}. Token-anropet skulle misslyckas.`
    } else if (!sysorg.enabled) {
      status = 'not_configured'
      message = 'Alla uppgifter finns men spåret är avstängt. Sätt SKV_SYSORG_ENABLED=true för att aktivera.'
    } else if (sysorg.isProduction) {
      status = 'production_ready'
      message = 'Systemorganisation konfigurerad mot Skatteverkets produktionsmiljö.'
    } else {
      status = 'sandbox_ready'
      message = sysorg.environmentExplicit
        ? 'Systemorganisation konfigurerad mot Skatteverkets testmiljö.'
        : 'Systemorganisation konfigurerad, men SKV_ENV är inte explicit satt — går mot testmiljön.'
    }
    entries.push({
      id: 'skatteverket_sysorg', name: 'Skatteverket (maskinell inlämning, systemorganisation)',
      responsible: 'superadmin', status, message_sv: message,
      missingEnvVars: sysorg.missing, docsPath: '/platform/skatteverket',
    })
  }

  // ── Enable Banking (PSD2) ──────────────────────────────────────────────────
  {
    const prodKeys = ['ENABLE_BANKING_APP_ID_PRODUCTION', 'ENABLE_BANKING_PRIVATE_KEY_PRODUCTION']
    const sandboxKeys = ['ENABLE_BANKING_APP_ID', 'ENABLE_BANKING_PRIVATE_KEY']
    const prod = groupState(env, prodKeys)
    const sandbox = groupState(env, sandboxKeys)
    let status: IntegrationReadinessStatus
    let message = ''
    let miss: string[] = []
    if (prod.state === 'all') {
      status = 'production_ready'
      message = 'Produktionsapp registrerad hos Enable Banking.'
    } else if (sandbox.state === 'all') {
      status = 'sandbox_ready'
      message = 'Sandbox-app konfigurerad — riktiga banker kräver Enable Bankings produktionsgodkännande.'
      miss = prod.missing
    } else if (sandbox.state === 'partial' || prod.state === 'partial') {
      status = 'misconfigured'
      miss = sandbox.state === 'partial' ? sandbox.missing : prod.missing
      message = `Ofullständig konfiguration — saknar ${miss.join(', ')}.`
    } else {
      status = 'requires_agreement'
      miss = sandboxKeys
      message = 'PSD2-åtkomst kräver ett Enable Banking-konto. Manuell bankfilsimport (camt/CSV) fungerar utan avtal.'
    }
    entries.push({
      id: 'enable_banking', name: 'Enable Banking (PSD2-bankkoppling)', responsible: 'superadmin',
      status, message_sv: message, missingEnvVars: miss, docsPath: '/settings/banking',
    })
  }

  // ── Bankgiro/Autogiro ──────────────────────────────────────────────────────
  entries.push({
    id: 'bankgiro', name: 'Bankgiro/Autogiro', responsible: 'company',
    status: 'requires_agreement',
    message_sv: 'Bankgironummer och Autogiro tecknas via företagets bank (Bankgirocentralen). Nordklart förbereder ansökan och hanterar filformaten (BG Max, LB, pain.001/002).',
    missingEnvVars: [], docsPath: '/bankgiro',
  })

  // ── Peppol e-invoicing ─────────────────────────────────────────────────────
  {
    const provider = env.PEPPOL_PROVIDER
    const isProd = env.NODE_ENV === 'production' && env.NEXT_PUBLIC_SELF_HOSTED !== 'true'
    const sandboxActive = provider === 'sandbox' || (!provider && !isProd)
    entries.push({
      id: 'peppol', name: 'Peppol e-faktura', responsible: 'superadmin',
      status: sandboxActive ? 'sandbox_ready' : 'requires_agreement',
      message_sv: sandboxActive
        ? 'Sandbox-accesspunkten är aktiv — produktion kräver avtal med en certifierad Peppol-accesspunkt.'
        : 'Kräver avtal med en certifierad Peppol-accesspunkt (Pagero/InExchange/Qvalia). PDF/e-post-fallback fungerar alltid.',
      missingEnvVars: sandboxActive ? [] : ['PEPPOL_PROVIDER'],
      docsPath: null,
    })
  }

  // ── Invoice financing ──────────────────────────────────────────────────────
  {
    const provider = env.INVOICE_FINANCING_PROVIDER
    const isProd = env.NODE_ENV === 'production' && env.NEXT_PUBLIC_SELF_HOSTED !== 'true'
    const sandboxActive = provider === 'sandbox' || (!provider && !isProd)
    entries.push({
      id: 'invoice_financing', name: 'Fakturafinansiering', responsible: 'superadmin',
      status: sandboxActive ? 'sandbox_ready' : 'requires_agreement',
      message_sv: sandboxActive
        ? 'Sandbox-finansiären är aktiv — hela flödet kan testas. Produktion kräver avtal med en finansieringspartner.'
        : 'Kräver avtal med en finansieringspartner.',
      missingEnvVars: [], docsPath: null,
    })
  }

  // ── Accounting-system providers ───────────────────────────────────────────
  const providerDefs: Array<{ id: string; name: string; keys: string[]; agreement_sv: string }> = [
    { id: 'fortnox', name: 'Fortnox (migrering)', keys: ['FORTNOX_CLIENT_ID', 'FORTNOX_CLIENT_SECRET'], agreement_sv: 'OAuth-klient utfärdas i Fortnox utvecklarportal.' },
    { id: 'visma', name: 'Visma eEkonomi (migrering)', keys: ['VISMA_CLIENT_ID', 'VISMA_CLIENT_SECRET'], agreement_sv: 'OAuth-klient utfärdas i Visma Developer Portal.' },
    { id: 'briox', name: 'Briox (migrering)', keys: ['BRIOX_CLIENT_ID'], agreement_sv: 'Integrationsklient utfärdas av Briox.' },
    { id: 'bjornlunden', name: 'Björn Lundén (migrering)', keys: ['BJORN_LUNDEN_CLIENT_ID', 'BJORN_LUNDEN_CLIENT_SECRET'], agreement_sv: 'App-uppgifter utfärdas i Björn Lundéns integrationsprogram.' },
  ]
  for (const def of providerDefs) {
    const g = groupState(env, def.keys)
    entries.push({
      id: def.id, name: def.name, responsible: 'superadmin',
      status: g.state === 'all' ? 'production_ready' : g.state === 'none' ? 'requires_agreement' : 'misconfigured',
      message_sv:
        g.state === 'all'
          ? 'Klientuppgifter konfigurerade.'
          : g.state === 'none'
            ? def.agreement_sv
            : `Ofullständig konfiguration — saknar ${g.missing.join(', ')}.`,
      missingEnvVars: g.missing, docsPath: '/extensions',
    })
  }

  // Bokio: private API token pasted by the user — no platform-side env needed.
  entries.push({
    id: 'bokio', name: 'Bokio (migrering)', responsible: 'company',
    status: 'production_ready',
    message_sv: 'Användaren klistrar in sin privata API-nyckel från Bokio — ingen plattformskonfiguration krävs.',
    missingEnvVars: [], docsPath: '/extensions',
  })

  // ── Bolagsverket ───────────────────────────────────────────────────────────
  {
    const g = groupState(env, ['BOLAGSVERKET_CLIENT_ID', 'BOLAGSVERKET_CLIENT_SECRET'])
    entries.push({
      id: 'bolagsverket', name: 'Bolagsverket (företagsuppslag)', responsible: 'superadmin',
      status: g.state === 'all' ? 'production_ready' : g.state === 'none' ? 'requires_agreement' : 'misconfigured',
      message_sv:
        g.state === 'all'
          ? 'API-uppgifter konfigurerade.'
          : g.state === 'none'
            ? 'API-åtkomst ansöks hos Bolagsverket. Manuell inmatning av företagsuppgifter fungerar utan.'
            : `Ofullständig konfiguration — saknar ${g.missing.join(', ')}.`,
      missingEnvVars: g.missing, docsPath: null,
    })
  }

  // ── Resend (e-post) ────────────────────────────────────────────────────────
  {
    const ok = present(env, 'RESEND_API_KEY')
    entries.push({
      id: 'resend', name: 'Resend (e-postutskick)', responsible: 'superadmin',
      status: ok ? 'production_ready' : 'not_configured',
      message_sv: ok ? 'API-nyckel konfigurerad.' : 'Sätt RESEND_API_KEY för fakturautskick och notiser via e-post.',
      missingEnvVars: ok ? [] : ['RESEND_API_KEY'],
      docsPath: null,
    })
  }

  // ── Stripe (betalning/prenumeration) ───────────────────────────────────────
  {
    const g = groupState(env, ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_TAX_ENABLED'])
    const mode = stripeCheckoutMode(env)
    let status: IntegrationReadinessStatus
    let message: string
    if (mode) {
      status = mode === 'test' ? 'sandbox_ready' : 'production_ready'
      message = mode === 'test'
        ? 'Stripe är inställt för test. Kontrollera testpriser och leverans av betalningsbesked.'
        : 'Stripe är inställt för produktion. Kontrollera skarpa priser och leverans av betalningsbesked.'
    } else if (g.state === 'none' && !present(env, 'STRIPE_TAX_MODE')) {
      status = 'not_configured'
      message = 'Konfigurera Stripe-nyckel, webhook och automatisk moms före försäljning.'
    } else {
      status = 'misconfigured'
      message = g.missing.length
        ? `Ofullständig konfiguration — saknar ${g.missing.join(', ')}.`
        : 'Kontrollera Stripe-nyckel, webhook och att automatisk moms är aktiverad.'
    }
    entries.push({
      id: 'stripe', name: 'Stripe (prenumerationer)', responsible: 'superadmin',
      status, message_sv: message, missingEnvVars: g.missing, docsPath: '/platform/price-plans',
    })
  }

  // ── AI document extraction (Anthropic/Bedrock/OpenAI) ─────────────────────
  {
    const anyProvider =
      Boolean(env.ANTHROPIC_API_KEY) || Boolean(env.AWS_ACCESS_KEY_ID) || Boolean(env.OPENAI_API_KEY)
    entries.push({
      id: 'document_extraction', name: 'AI-dokumenttolkning (kvitton/fakturor)', responsible: 'superadmin',
      status: anyProvider ? 'production_ready' : 'not_configured',
      message_sv: anyProvider
        ? 'Minst en AI-leverantör är konfigurerad för dokumenttolkning.'
        : 'Sätt ANTHROPIC_API_KEY, AWS-nycklar (Bedrock) eller OPENAI_API_KEY för AI-tolkning av kvitton och fakturor. Manuell registrering fungerar utan.',
      missingEnvVars: anyProvider ? [] : ['ANTHROPIC_API_KEY'],
      docsPath: '/extensions',
    })
  }

  // ── Cloud backup (Google Drive) ────────────────────────────────────────────
  {
    const g = groupState(env, ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'])
    entries.push({
      id: 'cloud_backup', name: 'Molnbackup (Google Drive)', responsible: 'superadmin',
      status: g.state === 'all' ? 'production_ready' : g.state === 'none' ? 'not_configured' : 'misconfigured',
      message_sv:
        g.state === 'all'
          ? 'Google OAuth-klient konfigurerad för molnbackup.'
          : g.state === 'none'
            ? 'Sätt GOOGLE_CLIENT_ID och GOOGLE_CLIENT_SECRET för att aktivera kundens Google Drive-backup.'
            : `Ofullständig konfiguration — saknar ${g.missing.join(', ')}.`,
      missingEnvVars: g.missing, docsPath: '/extensions',
    })
  }

  // ── Invoice inbox (Resend inbound) ─────────────────────────────────────────
  {
    const configured = Boolean(env.RESEND_API_KEY)
    entries.push({
      id: 'invoice_inbox', name: 'Fakturainkorg (inkommande e-post)', responsible: 'superadmin',
      status: configured ? 'production_ready' : 'not_configured',
      message_sv: configured
        ? 'Resend är konfigurerad — inkommande leverantörsfakturor kan tas emot via e-post.'
        : 'Fakturainkorgen kräver Resend (RESEND_API_KEY) med inbound-domän konfigurerad.',
      missingEnvVars: configured ? [] : ['RESEND_API_KEY'],
      docsPath: '/extensions',
    })
  }

  // ── Provider token encryption at rest ──────────────────────────────────────
  {
    const configured = Boolean(env.PROVIDER_TOKEN_ENCRYPTION_KEY)
    entries.push({
      id: 'provider_token_encryption', name: 'Tokenkryptering (migreringstokens)', responsible: 'superadmin',
      status: configured ? 'production_ready' : 'misconfigured',
      message_sv: configured
        ? 'Provider-tokens krypteras i vila (AES-256-GCM).'
        : 'PROVIDER_TOKEN_ENCRYPTION_KEY saknas — OAuth-tokens för migreringsleverantörer lagras i klartext. Sätt nyckeln före produktion.',
      missingEnvVars: configured ? [] : ['PROVIDER_TOKEN_ENCRYPTION_KEY'],
      docsPath: null,
    })
  }

  return entries
}
