import { TeamPanel } from '../TeamPanel'
import type { ComponentType } from 'react'
import { AccountSettingsContent } from './AccountSettingsContent'
import { CompanySettingsContent } from './CompanySettingsContent'
import { BookkeepingSettingsContent } from './BookkeepingSettingsContent'
import { TaxSettingsContent } from './TaxSettingsContent'
import { SalarySettingsContent } from './SalarySettingsContent'
import { InvoicingSettingsContent } from './InvoicingSettingsContent'
import { TemplatesSettingsContent } from './TemplatesSettingsContent'
import { BankingSettingsContent } from './BankingSettingsContent'
import { AutomationSettingsContent } from './AutomationSettingsContent'
import { AssistantSettingsContent } from './AssistantSettingsContent'
import { ApiSettingsContent } from './ApiSettingsContent'
import { BankIdSettingsContent } from './BankIdSettingsContent'
import { WebhooksSettingsContent } from './WebhooksSettingsContent'
import { IntegrationsSettingsContent } from './IntegrationsSettingsContent'

/**
 * Single source of truth mapping a settings section id to the component that
 * renders its content. Both the per-section route (`settings/<section>/page.tsx`,
 * a thin wrapper) and the routed settings modal (`SettingsModal` → `SettingsShell`)
 * resolve content through this map, so there is exactly one place a section's
 * composition lives.
 */
export const SETTINGS_SECTIONS: Record<string, ComponentType> = {
  team: TeamPanel,
  account: AccountSettingsContent,
  company: CompanySettingsContent,
  bookkeeping: BookkeepingSettingsContent,
  tax: TaxSettingsContent,
  salary: SalarySettingsContent,
  invoicing: InvoicingSettingsContent,
  templates: TemplatesSettingsContent,
  banking: BankingSettingsContent,
  automation: AutomationSettingsContent,
  assistant: AssistantSettingsContent,
  api: ApiSettingsContent,
  bankid: BankIdSettingsContent,
  webhooks: WebhooksSettingsContent,
  integrations: IntegrationsSettingsContent,
}

export type SettingsSectionId = keyof typeof SETTINGS_SECTIONS
