'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Building2, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/components/ui/use-toast'

export type LinkableCompany = {
  id: string
  name: string
  orgNumber: string | null
  requestApproval?: boolean
}

/**
 * Link a client company to the agency via /api/agency/clients.
 *
 * Only companies the current user administers can be linked directly
 * (activating a link grants the whole agency access to the client's books,
 * so foreign companies require the client's own approval — enforced by RLS).
 */
export function AddClientDialog({
  agencyId,
  agencyName,
  linkableCompanies,
}: {
  agencyId?: string
  agencyName?: string
  linkableCompanies: LinkableCompany[]
}) {
  const router = useRouter()
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [companyId, setCompanyId] = useState<string>('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const selected = linkableCompanies.find(company => company.id === companyId)
  const submit = async () => {
    if (!selected || isSubmitting) return
    setIsSubmitting(true)
    try {
      const response = await fetch('/api/agency/clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: companyId,
          status: selected.requestApproval ? 'pending' : 'active',
          ...(agencyId ? { agency_id: agencyId } : {}),
        }),
      })
      const body = await response.json().catch(() => ({}))

      if (!response.ok) {
        toast({
          title: 'Kundbolaget kunde inte kopplas',
          description: body.error ?? 'Ett oväntat fel uppstod. Försök igen.',
          variant: 'destructive',
        })
        return
      }

      toast({
        title: selected.requestApproval ? 'Ny förfrågan skapad' : 'Kundbolag kopplat',
        description: selected.requestApproval ? 'Kunden behöver godkänna den nya förfrågan.' : 'Bolaget syns nu i byråns kundlista.',
      })
      setCompanyId('')
      setOpen(false)
      router.refresh()
    } catch {
      toast({
        title: 'Kundbolaget kunde inte kopplas',
        description: 'Ett oväntat fel uppstod. Försök igen.',
        variant: 'destructive',
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Building2 className="mr-2 h-4 w-4" />
          Koppla kundbolag{agencyName && ` · ${agencyName}`}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Koppla ett kundbolag till byrån</DialogTitle>
          <DialogDescription>
            Nya bolag som du administrerar kopplas direkt. Tidigare uppdrag kräver ett nytt godkännande från kunden.
          </DialogDescription>
        </DialogHeader>
        {linkableCompanies.length === 0 ? (
          <div className="rounded-2xl border bg-muted/40 p-4 text-sm text-muted-foreground">
            Du administrerar inga bolag som kan kopplas just nu. Skapa kundens arbetsyta först,
            eller be kundbolagets ägare att godkänna byråns åtkomst.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Kundbolag</Label>
              <Select value={companyId} onValueChange={setCompanyId}>
                <SelectTrigger aria-label="Kundbolag">
                  <SelectValue placeholder="Välj bolag" />
                </SelectTrigger>
                <SelectContent>
                  {linkableCompanies.map((company) => (
                    <SelectItem key={company.id} value={company.id}>
                      {company.name}
                      {company.orgNumber ? ` (${company.orgNumber})` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button className="w-full" onClick={submit} disabled={isSubmitting || !selected}>
              {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {selected?.requestApproval ? 'Begär nytt godkännande' : 'Koppla bolaget'}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
