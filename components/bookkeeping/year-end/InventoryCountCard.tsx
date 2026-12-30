'use client'

import { Fragment, FormEvent, useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useToast } from '@/components/ui/use-toast'
import { getYearEndApiErrorMessage } from '@/lib/year-end/api-error'
import { formatCurrency, formatDate } from '@/lib/utils'

/**
 * Lagerinventering vid bokslut. Statutory year-end surface (Swedish only).
 * Enter the counted inventory at anskaffningsvärde (FIFO) per account; the
 * lagerförändring is booked against the class-4 change account.
 */

interface InventoryAccount {
  account: string
  label: string
  change_account: string
  booked_balance: number
}

export function InventoryCountCard({ periodId, companyId }: { periodId: string; companyId: string | null }) {
  return <InventoryForm key={`${companyId}:${periodId}`} periodId={periodId} companyId={companyId} />
}

function InventoryForm({ periodId, companyId }: { periodId: string; companyId: string | null }) {
  const { toast } = useToast()
  const [loadError, setLoadError] = useState(false)
  const [version, setVersion] = useState('')
  const [extra, setExtra] = useState<Record<string, number>>({})
  const [accounts, setAccounts] = useState<InventoryAccount[] | null>(null)
  const [balanceDate, setBalanceDate] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const suffix = companyId ? `?company_id=${encodeURIComponent(companyId)}` : ''
  const url = `/api/bookkeeping/fiscal-periods/${encodeURIComponent(periodId)}/inventory${suffix}`

  const load = useCallback(async () => {
    try {
      const response = await fetch(url, { cache: 'no-store' })
      const body = await response.json()
      if (!response.ok || !body.data?.version) throw new Error('Lagersaldot kunde inte hämtas.')
      setLoadError(false)
      setVersion(body.data.version)
      setExtra({})
      setAccounts(body.data.accounts as InventoryAccount[])
      setBalanceDate(body.data.balance_date as string)
    } catch {
      setLoadError(true)
      setVersion('')
    }
  }, [url])

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0)
    return () => clearTimeout(timer)
  }, [load])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const alternative = form.has('alternative')
    let missingCost = false
    const counts = (accounts ?? []).flatMap(({ account }) => {
      const netValues = form.getAll(`nrv-${account}`)
      const groups = form.getAll(`cost-${account}`).flatMap((cost, i) => {
        const nrv = netValues[i]
        if (!String(cost).trim()) {
          if (nrv) missingCost = true
          return []
        }
        return [{ cost: Number(cost), net_realizable_value: nrv ? Number(nrv) : null }]
      })
      if (!groups.length) return []
      return [{
        account,
        ...groups[0],
        additional_groups: groups.slice(1),
        method: alternative ? 'alternative_97' : 'lowest_value',
      }]
    })
    if (missingCost) {
      toast({ title: 'Ange anskaffningsvärde för varje grupp med nettoförsäljningsvärde.' })
      return
    }
    if (!counts.length) {
      toast({ title: 'Ange anskaffningsvärde för minst ett lagerkonto.' })
      return
    }
    setBusy(true)
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ counts, expected_version: version, complete_eligible_inventory: alternative }),
      })
      const body = await response.json().catch(() => null)
      if (response.status === 409) await load()
      if (!response.ok) throw new Error(getYearEndApiErrorMessage(body, 'Lagerförändringen kunde inte bokföras.', response.status))
      toast({
        title: body.data.journal_entry ? 'Lagerförändring bokförd' : 'Ingen förändring',
        description: body.data.journal_entry ? 'Verifikationen är daterad på balansdagen.' : 'Bokfört lager stämmer redan med inventeringen.',
      })
      await load()
    } catch (error) {
      toast({ title: 'Kunde inte bokföra', description: error instanceof Error ? error.message : 'Okänt fel', variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Lagerinventering</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Ange inventerat lager per {balanceDate ? formatDate(balanceDate) : 'balansdagen'} till anskaffningsvärde (först in, först ut).
          Ange nettoförsäljningsvärdet om det är lägre. Jämför varje vara eller homogen varugrupp för sig.
          Tomma konton lämnas oförändrade. Ange noll för tömda lager.
        </p>
        {loadError ? (
          <div role="alert">
            Lagersaldot kunde inte hämtas. <Button type="button" onClick={() => void load()}>Försök igen</Button>
          </div>
        ) : !accounts ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <form key={version} onSubmit={submit} className="space-y-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Konto</TableHead>
                  <TableHead className="text-right">Bokfört</TableHead>
                  <TableHead>Anskaffningsvärde</TableHead>
                  <TableHead>Nettoförsäljningsvärde</TableHead>
                  <TableHead>Varugrupp</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {accounts.map((a) => (
                  <Fragment key={a.account}>
                    {Array.from({ length: 1 + (extra[a.account] ?? 0) }, (_, index) => {
                      const id = `${a.account}-${index}`
                      return (
                        <TableRow key={id}>
                          <TableCell>{a.account} {index ? `Grupp ${index + 1}` : a.label}</TableCell>
                          <TableCell className="text-right tabular-nums">{!index && formatCurrency(a.booked_balance)}</TableCell>
                          <TableCell>
                            <Label htmlFor={`cost-${id}`} className="sr-only">Anskaffningsvärde {a.account} grupp {index + 1}</Label>
                            <Input id={`cost-${id}`} name={`cost-${a.account}`} type="number" min="0" step="0.01" />
                          </TableCell>
                          <TableCell>
                            <Label htmlFor={`nrv-${id}`} className="sr-only">Nettoförsäljningsvärde {a.account} grupp {index + 1}</Label>
                            <Input id={`nrv-${id}`} name={`nrv-${a.account}`} type="number" min="0" step="0.01" />
                          </TableCell>
                          <TableCell>
                            {!index && <Button type="button" variant="outline" size="sm" disabled={busy || extra[a.account] >= 500}
                              onClick={() => setExtra((old) => ({ ...old, [a.account]: (old[a.account] ?? 0) + 1 }))}>
                              Lägg till
                            </Button>}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
            <div className="flex items-start gap-2">
              <Checkbox id="alternative" name="alternative" />
              <Label htmlFor="alternative" className="leading-relaxed">
                Pröva 97 % av hela lagrets anskaffningsvärde. Det lägre totalvärdet används (K2 12.5).
                Jag bekräftar att hela varulagret ingår och att det saknar undantagna tillgångar enligt 17 kap. 4 § IL
                såsom fastigheter, värdepapper, lånefordringar, elcertifikat och utsläppsrätter.
                Hantera pågående arbeten separat.
              </Label>
            </div>
            <div className="flex justify-end">
              <Button disabled={busy || !version} type="submit">Bokför lagerförändring</Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
