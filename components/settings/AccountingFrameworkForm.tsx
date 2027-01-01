'use client'

import { useState } from 'react'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useToast } from '@/components/ui/use-toast'
import type { AccountingFramework } from '@/types'
import { Loader2 } from 'lucide-react'

interface AccountingFrameworkFormProps {
  /** Current framework on the company row. */
  current: AccountingFramework
  /** Bubble up after a successful save so parent state can refresh. */
  onSaved?: (next: AccountingFramework) => void
}

/**
 * K2/K3 selector for AB. Lives on the bookkeeping settings page. Renders nothing
 * for non-AB entities — the parent gates this component by entity_type.
 *
 * This company default does not establish K2 eligibility. Saved annual
 * reports retain their period-specific choice and assessment.
 */
export function AccountingFrameworkForm({ current, onSaved }: AccountingFrameworkFormProps) {
  const { toast } = useToast()
  const [selected, setSelected] = useState<AccountingFramework>(current)
  const [pending, setPending] = useState<AccountingFramework | null>(null)
  const [saving, setSaving] = useState(false)

  async function persist(next: AccountingFramework) {
    setSaving(true)
    try {
      const res = await fetch('/api/company/current', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accounting_framework: next }),
      })
      const body = await res.json()
      if (!res.ok) {
        toast({
          title: 'Kunde inte spara',
          description: body?.error ?? 'Försök igen.',
          variant: 'destructive',
        })
        setSelected(current)
        return
      }
      toast({
        title: 'Sparat',
        description:
          next === 'k3'
            ? 'K3 är valt i företagsinställningarna. Kontrollera förutsättningarna för K3 i årsredovisningen för respektive år.'
            : 'K2 är valt i företagsinställningarna. Kontrollera att bolaget får använda K2 för aktuellt år.',
      })
      onSaved?.(next)
    } catch {
      toast({
        title: 'Kunde inte spara',
        description: 'Försök igen.',
        variant: 'destructive',
      })
      setSelected(current)
    } finally {
      setSaving(false)
      setPending(null)
    }
  }

  function handleChange(next: string) {
    const value = next as AccountingFramework
    if (value === selected) return
    // K2 → K3 is the consequential direction: confirm before persisting.
    if (selected === 'k2' && value === 'k3') {
      setPending(value)
      return
    }
    setSelected(value)
    void persist(value)
  }

  return (
    <section className="space-y-4">
      <h2 className="text-sm font-medium uppercase tracking-wider text-muted-foreground">
        Redovisningsregelverk
      </h2>
      <div className="space-y-2">
        <Label htmlFor="accounting_framework">Regelverk</Label>
        <Select
          value={selected}
          onValueChange={handleChange}
          disabled={saving}
        >
          <SelectTrigger id="accounting_framework" className="w-full max-w-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="k2">K2 (BFNAR 2016:10) — mindre företag</SelectItem>
            <SelectItem value="k3">K3 (BFNAR 2012:1)</SelectItem>
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">
          Pröva K2 för varje räkenskapsår. Bolaget räknas som större om minst två av samma
          gränsvärden överskrids under vart och ett av de två senaste räkenskapsåren.
          Gränserna är 50 anställda i medeltal, 40 miljoner kr i balansomslutning och
          80 miljoner kr i nettoomsättning. Kontrollera även reglerad handel, koncernförhållanden
          och särskilda K2-hinder. Även mindre aktiebolag kan behöva använda K3.
        </p>
      </div>

      <Dialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Byta till K3?</DialogTitle>
            <DialogDescription className="space-y-2 pt-2">
              <span className="block">
                Mindre fristående privata aktiebolag som uppfyller villkoren kan låsa en slutlig PDF efter K3-granskning.
                Övriga behöver färdigställa årsredovisningen externt. Inlämning sker utanför Nordklart.
                Valet av K3 medför i sig inget krav på kassaflödesanalys för mindre aktiebolag.
              </span>
              <span className="block">
                Kontrollera övergångsreglerna innan du byter. Ett sparat regelval för ett
                enskilt räkenskapsår ligger kvar. Vill du byta företagsinställningen?
              </span>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setPending(null)}
              disabled={saving}
            >
              Avbryt
            </Button>
            <Button
              onClick={() => {
                if (!pending) return
                setSelected(pending)
                void persist(pending)
              }}
              disabled={saving}
            >
              {saving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Sparar…
                </>
              ) : (
                'Byt till K3'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
