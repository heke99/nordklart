'use client'

import { createContext, useContext } from 'react'
import { usePathname } from 'next/navigation'
import { resolveWorkspaceType } from '@/lib/workspace/resolve'
import type { Company, CompanyRole, Team } from '@/types'

interface CompanyContextValue {
  company: Company | null
  role: CompanyRole | null
  /**
   * Server-resolved effective write capability for the active company
   * (resolve_company_access → canWrite). Unlike the legacy role check this
   * accounts for agency reviewer/read-only staff and `active_limited`
   * memberships — keep UI gating in sync with the API/RLS layers.
   */
  canWrite: boolean
  companies: { company: Pick<Company, 'id' | 'name'>; role: CompanyRole }[]
  isTeamMember: boolean
  team: Team | null
  isSandbox: boolean
  aiAvailable?: boolean
  workspaceType: 'company' | 'agency' | 'platform'
  agencyId: string | null
  canManageAgency: boolean
  canManagePlatform: boolean
}

const CompanyContext = createContext<CompanyContextValue | null>(null)

export function CompanyProvider({
  children,
  value,
}: {
  children: React.ReactNode
  value: CompanyContextValue
}) {
  // The dashboard layout is shared across Next client navigations. Resolve
  // explicit workspace URLs again when navigating via a link or Back.
  const pathname = usePathname()
  const workspaceType = value.company ? resolveWorkspaceType({
    pathname,
    preferredWorkspaceType: value.workspaceType,
    canManageAgency: value.canManageAgency,
    canManagePlatform: value.canManagePlatform,
  }) : value.workspaceType
  const context = workspaceType === value.workspaceType ? value : { ...value, workspaceType }
  return <CompanyContext.Provider value={context}>{children}</CompanyContext.Provider>
}

export function useCompany() {
  const ctx = useContext(CompanyContext)
  if (!ctx) throw new Error('useCompany must be used within CompanyProvider')
  return ctx
}

export function useCompanyOptional() {
  return useContext(CompanyContext)
}
