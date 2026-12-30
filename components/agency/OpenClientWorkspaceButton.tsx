'use client'

import { createContext, useContext, useState, type ReactNode } from 'react'
import { createWorkspaceSwitch } from '@/lib/agency/workspace-switch'
import { ArrowUpRight, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/use-toast'
import { switchCompany } from '@/lib/company/actions'

const WorkspaceContext = createContext<{
  pending: string | null
  open: ReturnType<typeof createWorkspaceSwitch>
} | null>(null)

export function WorkspaceSwitchGroup({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<string | null>(null)
  const [open] = useState(() => createWorkspaceSwitch(switchCompany, setPending))
  return <WorkspaceContext.Provider value={{ pending, open }}>{children}</WorkspaceContext.Provider>
}

/**
 * Switches the active company context to the client and performs a hard
 * navigation to /app — the same teardown semantics as CompanySwitcher, so
 * nothing from the previous company context can survive the switch.
 */
export function OpenClientWorkspaceButton({ companyId, companyName }: { companyId: string; companyName?: string }) {
  const { toast } = useToast()
  const group = useContext(WorkspaceContext)
  if (!group) throw new Error('WorkspaceSwitchGroup saknas.')
  const { open, pending } = group

  const openWorkspace = async () => {
    const result = await open(companyId)
    if (!result) return
    if (result.error) {
      toast({
        title: 'Kunde inte öppna kundens arbetsyta',
        description: result.error,
        variant: 'destructive',
      })
      return
    }
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const channel = new BroadcastChannel('nordklart-company-switch')
        channel.postMessage({ companyId })
        channel.close()
      } catch {
        // Best-effort — the hard reload below still corrects this tab.
      }
    }
    window.location.assign('/app')
  }

  return (
    <Button aria-label={companyName ? `Öppna ${companyName}` : undefined} variant="ghost" size="sm" onClick={openWorkspace} disabled={pending !== null}>
      {pending === companyId ? (
        <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
      ) : (
        <ArrowUpRight className="mr-1 h-3.5 w-3.5" />
      )}
      Öppna
    </Button>
  )
}
