'use client'

import { announceCompanySwitch } from '@/lib/company/switch-channel'
import { createContext, useContext, useId, useState, type ReactNode } from 'react'
import { createWorkspaceSwitch, selectWorkspaceCompany } from '@/lib/agency/workspace-switch'
import { ArrowUpRight, Loader2 } from 'lucide-react'
import { toast } from '@/components/ui/use-toast'

type SwitchWarning = { companyId: string; message: string }

const WorkspaceContext = createContext<{
  pending: string | null
  warning: SwitchWarning | null
  setWarning: (warning: SwitchWarning) => void
  open: ReturnType<typeof createWorkspaceSwitch>
} | null>(null)

export function WorkspaceSwitchGroup({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<string | null>(null)
  const [warning, setWarning] = useState<SwitchWarning | null>(null)
  const [open] = useState(() => createWorkspaceSwitch(selectWorkspaceCompany, id => {
    if (id !== null) setWarning(null)
    setPending(id)
  }))
  return <WorkspaceContext.Provider value={{ pending, open, warning, setWarning }}>{children}</WorkspaceContext.Provider>
}

/**
 * Switches the active company context to the client and performs a hard
 * navigation to /app — the same teardown semantics as CompanySwitcher, so
 * nothing from the previous company context can survive the switch.
 */
export function OpenClientWorkspaceButton({ companyId, companyName }: { companyId: string; companyName?: string }) {
  const group = useContext(WorkspaceContext)
  const warningId = useId()
  if (!group) throw new Error('WorkspaceSwitchGroup saknas.')
  const { open, pending, warning, setWarning } = group
  const message = warning?.companyId === companyId ? warning.message : null

  const openWorkspace = async () => {
    const result = await open(companyId)
    if (!result) return
    if (result.error) {
      if (result.unconfirmed) {
        setWarning({ companyId, message: result.error })
        return
      }
      toast({
        title: 'Kunde inte öppna kundens arbetsyta',
        description: result.error,
        variant: 'destructive',
      })
      return
    }
    announceCompanySwitch(companyId)
    window.location.assign('/app')
  }

  return (
    <>
      <button type="button" aria-label={companyName ? `Öppna ${companyName}` : undefined}
        aria-describedby={message ? warningId : undefined} onClick={openWorkspace} disabled={pending !== null}>
        {pending === companyId ? (
          <Loader2 className="animate-spin" />
        ) : (
          <ArrowUpRight />
        )}
        Öppna
      </button>
      {message && <p id={warningId} role="alert" className="mt-2 max-w-xs whitespace-normal text-left text-sm text-destructive">{message}</p>}
    </>
  )
}
