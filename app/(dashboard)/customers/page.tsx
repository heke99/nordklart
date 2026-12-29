'use client'

import { loadRegister } from '@/lib/api/load-register'
import { useState, useEffect, useMemo, useCallback, Suspense } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useSearchParams, useRouter, usePathname } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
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
import { getErrorMessage, type ErrorLocale } from '@/lib/errors/get-error-message'
import { Plus, Search, Users, Lock, ChevronUp, ChevronDown, ChevronsUpDown } from 'lucide-react'
import CustomerForm from '@/components/customers/CustomerForm'
import { EmptyCustomers, EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { formatDate } from '@/lib/utils'
import Link from 'next/link'
import { useCompany } from '@/contexts/CompanyContext'
import { useCanWrite } from '@/lib/hooks/use-can-write'
import type { Customer, CustomerType, CreateCustomerInput } from '@/types'

const CUSTOMER_TYPE_LABEL_KEYS: Record<CustomerType, string> = {
  individual: 'type_individual',
  swedish_business: 'type_swedish_business',
  eu_business: 'type_eu_business',
  non_eu_business: 'type_non_eu_business',
}

type SortColumn = 'name' | 'customer_type' | 'identifier' | 'email' | 'city' | 'created_at'
type SortDir = 'asc' | 'desc'

const SORTABLE_COLUMNS: ReadonlyArray<SortColumn> = [
  'name',
  'customer_type',
  'identifier',
  'email',
  'city',
  'created_at',
]

function getInitials(name: string): string {
  return name
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

function getIdentifier(customer: Customer): string {
  // The list never receives a personnummer — the API masks it. Search and
  // display both work off the last four digits.
  return customer.org_number || customer.personal_number_masked || ''
}

function compareStrings(a: string, b: string): number {
  return a.localeCompare(b, 'sv', { sensitivity: 'base' })
}

function SortableHeader({
  column,
  label,
  className,
  sortColumn,
  sortDir,
  onSort,
}: {
  column: SortColumn
  label: string
  className?: string
  sortColumn: SortColumn
  sortDir: SortDir
  onSort: (column: SortColumn) => void
}) {
  const isActive = sortColumn === column
  const Icon = isActive ? (sortDir === 'asc' ? ChevronUp : ChevronDown) : ChevronsUpDown
  return (
    <TableHead className={className}>
      <button
        type="button"
        onClick={() => onSort(column)}
        className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors"
      >
        {label}
        <Icon className="h-3 w-3 opacity-70" aria-hidden="true" />
      </button>
    </TableHead>
  )
}

function CustomersPageInner() {
  const { company } = useCompany()
  const { canWrite } = useCanWrite()
  const [customers, setCustomers] = useState<Customer[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [dialogRequested, setDialogRequested] = useState(false)
  const [isCreating, setIsCreating] = useState(false)
  const { toast } = useToast()
  const t = useTranslations('customers')
  const errorLocale = useLocale() as ErrorLocale

  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const archived = searchParams.get('archived') === '1'
  const searchTerm = searchParams.get('q') ?? ''
  function setSearchTerm(value: string) {
    const params = new URLSearchParams(searchParams.toString())
    if (value) params.set('q', value)
    else params.delete('q')
    window.history.replaceState(null, '', pathname + '?' + params)
  }
  const customerUrl = (id: string) => '/customers/' + id + (searchParams.size ? '?' + searchParams : '')
  const otherList = new URLSearchParams(searchParams.toString())
  if (archived) otherList.delete('archived')
  else otherList.set('archived', '1')
  const openFromCommand = searchParams.get('new') === '1'
  const isDialogOpen = canWrite && (dialogRequested || openFromCommand)

  function setIsDialogOpen(next: boolean) {
    setDialogRequested(next)
    if (!next && openFromCommand) {
      const params = new URLSearchParams(searchParams.toString())
      params.delete('new')
      router.replace(params.size ? `${pathname}?${params}` : pathname, { scroll: false })
    }
  }

  const sortParam = searchParams.get('sort')
  const dirParam = searchParams.get('dir')
  const sortColumn: SortColumn = (SORTABLE_COLUMNS as ReadonlyArray<string>).includes(sortParam ?? '')
    ? (sortParam as SortColumn)
    : 'name'
  const sortDir: SortDir = dirParam === 'desc' ? 'desc' : 'asc'

  const updateSort = useCallback(
    (column: SortColumn) => {
      const params = new URLSearchParams(searchParams.toString())
      let nextDir: SortDir = 'asc'
      if (column === sortColumn) {
        nextDir = sortDir === 'asc' ? 'desc' : 'asc'
      }
      params.set('sort', column)
      params.set('dir', nextDir)
      router.replace(`${pathname}?${params.toString()}`, { scroll: false })
    },
    [searchParams, sortColumn, sortDir, router, pathname]
  )

  async function fetchCustomers(signal: AbortSignal) {
    if (!company) return
    setIsLoading(true)
    const data = await loadRegister<Customer>('customers', company.id, signal, archived)
    if (signal.aborted) return
    if (!data) {
      setCustomers([])
      toast({
        title: t('load_failed_title'),
        description: t('load_failed_description'),
        variant: 'destructive',
      })
    } else {
      setCustomers(data || [])
    }
    setIsLoading(false)
  }

  useEffect(() => {
    // Defer to the next macrotask so the synchronous setState inside
    // fetchCustomers does not run directly within the effect body.
    const controller = new AbortController()
    const timer = setTimeout(() => {
      fetchCustomers(controller.signal)
    }, 0)
    return () => { controller.abort(); clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company?.id, archived])

  async function handleCreateCustomer(data: CreateCustomerInput) {
    setIsCreating(true)

    const response = await fetch('/api/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })

    const result = await response.json()

    if (!response.ok) {
      toast({
        title: t('create_failed_title'),
        description: getErrorMessage(result, { context: 'customer', locale: errorLocale }),
        variant: 'destructive',
      })
    } else {
      toast({
        title: t('created_title'),
        description: t('created_description', { name: data.name }),
      })
      if (archived) router.push('/customers')
      else setCustomers([...customers, result.data])
      setIsDialogOpen(false)
    }

    setIsCreating(false)
  }

  const filteredCustomers = useMemo(() => {
    const term = searchTerm.trim().toLowerCase()
    if (!term) return customers
    return customers.filter((c) => {
      return (
        c.name.toLowerCase().includes(term) ||
        c.email?.toLowerCase().includes(term) ||
        c.org_number?.includes(term) ||
        c.personal_number_masked?.includes(term) ||
        c.city?.toLowerCase().includes(term) ||
        c.notes?.toLowerCase().includes(term)
      )
    })
  }, [customers, searchTerm])

  const sortedCustomers = useMemo(() => {
    const arr = [...filteredCustomers]
    arr.sort((a, b) => {
      let av = ''
      let bv = ''
      switch (sortColumn) {
        case 'name':
          av = a.name || ''
          bv = b.name || ''
          break
        case 'customer_type':
          av = a.customer_type || ''
          bv = b.customer_type || ''
          break
        case 'identifier':
          av = getIdentifier(a)
          bv = getIdentifier(b)
          break
        case 'email':
          av = a.email || ''
          bv = b.email || ''
          break
        case 'city':
          av = a.city || ''
          bv = b.city || ''
          break
        case 'created_at':
          av = a.created_at || ''
          bv = b.created_at || ''
          break
      }
      const cmp = compareStrings(av, bv)
      return sortDir === 'asc' ? cmp : -cmp
    })
    return arr
  }, [filteredCustomers, sortColumn, sortDir])

  return (
    <div className="space-y-8">
      <PageHeader
        title={t('title')}
        action={
          <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
            <DialogTrigger asChild>
              <Button
                disabled={!canWrite}
                title={!canWrite ? t('viewer_disabled_tooltip') : undefined}
              >
                {canWrite ? (
                  <Plus className="mr-2 h-4 w-4" />
                ) : (
                  <Lock className="mr-2 h-4 w-4" />
                )}
                {t('new_customer')}
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-2xl max-h-[95dvh] sm:max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{t('add_customer')}</DialogTitle>
              </DialogHeader>
              <CustomerForm
                onSubmit={handleCreateCustomer}
                isLoading={isCreating}
              />
            </DialogContent>
          </Dialog>
        }
      />

      <Link href={otherList.size ? '/customers?' + otherList : '/customers'} className="text-sm underline">
        {archived ? t('show_active') : t('show_archive')}
      </Link>
      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder={t('search_placeholder')}
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="pl-10"
        />
      </div>

      {/* Customer list */}
      {isLoading ? (
        <>
          {/* Desktop skeleton */}
          <Card className="hidden md:block">
            <CardContent className="p-6 space-y-3">
              {[1, 2, 3, 4, 5].map((i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </CardContent>
          </Card>
          {/* Mobile skeleton */}
          <div className="grid gap-4 md:hidden">
            {[1, 2, 3].map((i) => (
              <Card key={i}>
                <CardHeader>
                  <Skeleton className="h-5 w-1/2" />
                  <Skeleton className="h-4 w-1/3 mt-2" />
                </CardHeader>
                <CardContent>
                  <Skeleton className="h-4 w-full" />
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      ) : sortedCustomers.length === 0 ? (
        <Card>
          <CardContent className="p-0">
            {searchTerm || archived ? (
              <EmptyState
                icon={Users}
                title={t('no_search_results_title')}
                description={t('no_search_results_description', { term: searchTerm })}
              />
            ) : (
              <EmptyCustomers onAction={() => setIsDialogOpen(true)} />
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Desktop table */}
          <Card className="hidden md:block">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortableHeader
                      column="name"
                      label={t('col_name')}
                      sortColumn={sortColumn}
                      sortDir={sortDir}
                      onSort={updateSort}
                    />
                    <SortableHeader
                      column="customer_type"
                      label={t('col_type')}
                      sortColumn={sortColumn}
                      sortDir={sortDir}
                      onSort={updateSort}
                    />
                    <SortableHeader
                      column="identifier"
                      label={t('col_identifier')}
                      sortColumn={sortColumn}
                      sortDir={sortDir}
                      onSort={updateSort}
                    />
                    <SortableHeader
                      column="email"
                      label={t('col_email')}
                      sortColumn={sortColumn}
                      sortDir={sortDir}
                      onSort={updateSort}
                    />
                    <SortableHeader
                      column="city"
                      label={t('col_city')}
                      sortColumn={sortColumn}
                      sortDir={sortDir}
                      onSort={updateSort}
                    />
                    <SortableHeader
                      column="created_at"
                      label={t('col_created')}
                      className="text-right"
                      sortColumn={sortColumn}
                      sortDir={sortDir}
                      onSort={updateSort}
                    />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedCustomers.map((customer) => {
                    const identifier = getIdentifier(customer)
                    return (
                      <TableRow
                        key={customer.id}
                        className="cursor-pointer"
                        onClick={() => router.push(customerUrl(customer.id))}
                      >
                        <TableCell className="font-medium">
                          <Link
                            href={customerUrl(customer.id)}
                            className="hover:text-primary transition-colors"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {customer.name}
                          </Link>
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary">
                            {t(CUSTOMER_TYPE_LABEL_KEYS[customer.customer_type])}
                          </Badge>
                        </TableCell>
                        <TableCell className="tabular-nums text-muted-foreground">
                          <div className="flex items-center gap-2">
                            <span>{identifier || '—'}</span>
                            {customer.org_number && customer.vat_number_validated && (
                              <Badge variant="success" className="text-xs">
                                {t('verified')}
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground truncate max-w-[220px]">
                          {customer.email || '—'}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {customer.city || '—'}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-muted-foreground">
                          {formatDate(customer.created_at)}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Mobile card list */}
          <div className="grid gap-4 md:hidden">
            {sortedCustomers.map((customer) => (
              <Link key={customer.id} href={customerUrl(customer.id)}>
                <Card className="cursor-pointer transition-colors duration-150 hover:bg-secondary/60 h-full group">
                  <CardHeader className="pb-3">
                    <div className="flex items-center gap-3.5">
                      <div className="h-11 w-11 rounded-full bg-secondary flex items-center justify-center shrink-0 text-sm font-semibold tracking-tight">
                        {getInitials(customer.name)}
                      </div>
                      <div className="min-w-0">
                        <CardTitle className="text-base truncate group-hover:text-primary transition-colors">
                          {customer.name}
                        </CardTitle>
                        <Badge variant="secondary" className="mt-1">
                          {t(CUSTOMER_TYPE_LABEL_KEYS[customer.customer_type])}
                        </Badge>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-1.5 text-sm text-muted-foreground">
                      {customer.email && <p className="truncate">{customer.email}</p>}
                      {getIdentifier(customer) && (
                        <div className="flex items-center gap-2 tabular-nums">
                          <span>{getIdentifier(customer)}</span>
                          {customer.org_number && customer.vat_number_validated && (
                            <Badge variant="success" className="text-xs">
                              {t('verified')}
                            </Badge>
                          )}
                        </div>
                      )}
                      {customer.city && (
                        <p>
                          {customer.city}, {customer.country}
                        </p>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export default function CustomersPage() {
  return (
    <Suspense fallback={null}>
      <CustomersPageInner />
    </Suspense>
  )
}
