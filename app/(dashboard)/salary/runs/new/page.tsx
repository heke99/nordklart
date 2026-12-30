'use client'

import { suggestedPayDate } from '@/lib/salary/payment/payment-day'
import { useSalaryDefaults } from '@/lib/hooks/use-salary-defaults'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useToast } from '@/components/ui/use-toast'
import { getErrorMessage } from '@/lib/errors/get-error-message'

export default function NewSalaryRunPage() {
  const defaults = useSalaryDefaults()
  const router = useRouter()
  const { toast } = useToast()
  const [saving, setSaving] = useState(false)

  const defaultPayDate = suggestedPayDate()
  const [defaultYear, defaultMonth] = defaultPayDate.split('-').map(Number)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!defaults) return
    setSaving(true)

    const form = new FormData(e.currentTarget)
    const body = {
      period_year: parseInt(form.get('period_year') as string),
      period_month: parseInt(form.get('period_month') as string),
      payment_date: form.get('payment_date') as string,
      voucher_series: form.get('voucher_series') as string || defaults.voucher_series,
    }

    const res = await fetch('/api/salary/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

    if (res.ok) {
      const { data } = await res.json()
      toast({ title: 'Lönekörning skapad' })
      router.push(`/salary/runs/${data.id}`)
    } else {
      const result = await res.json()
      toast({
        title: 'Kunde inte skapa lönekörning',
        description: getErrorMessage(result, { context: 'salary', statusCode: res.status }),
        variant: 'destructive',
      })
    }

    setSaving(false)
  }

  if (!defaults) return <p role="status">{defaults === null ? 'Kunde inte läsa löneinställningar. Ladda om sidan.' : 'Läser löneinställningar…'}</p>

  return (
    <div className="space-y-8 max-w-2xl mx-auto">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/salary" aria-label="Tillbaka till löner"><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <h1 className="font-display text-2xl md:text-3xl font-medium tracking-tight">Ny lönekörning</h1>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Period och utbetalning</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="period_year">År</Label>
                <Input id="period_year" name="period_year" type="number" defaultValue={defaultYear} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="period_month">Månad (1-12)</Label>
                <Input id="period_month" name="period_month" type="number" min="1" max="12" defaultValue={defaultMonth} required />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="payment_date">Utbetalningsdag</Label>
              <Input id="payment_date" name="payment_date" type="date" defaultValue={defaultPayDate} required />
              <p className="text-xs text-muted-foreground">Förslaget är den 25:e eller föregående bankdag. Kontrollera faktisk utbetalningsdag och bankens bryttid.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="voucher_series">Verifikationsserie</Label>
              <Input id="voucher_series" name="voucher_series" defaultValue={defaults.voucher_series} maxLength={1} className="max-w-20" />
              <p className="text-xs text-muted-foreground">En bokstav A–Z. Standard: {defaults.voucher_series}</p>
            </div>
          </CardContent>
        </Card>

        <div className="flex justify-end gap-3">
          <Button variant="outline" asChild>
            <Link href="/salary">Avbryt</Link>
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Skapar...' : 'Skapa och fortsätt'}
            <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        </div>
      </form>
    </div>
  )
}
