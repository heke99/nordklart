'use client'

import { useState, useEffect } from 'react'
import { useCompany } from '@/contexts/CompanyContext'
import { salaryDefaults, type SalaryDefaults } from '@/lib/salary/defaults'

export function useSalaryDefaults() {
  const { company } = useCompany()
  const id = company?.id
  const [result, setResult] = useState<{id: string; settings: SalaryDefaults | null}>()
  useEffect(() => {
    if (!id) return
    const controller = new AbortController()
    async function read(companyId: string) {
      let settings: SalaryDefaults | null = null
      try {
        const response = await fetch('/api/settings', { signal: controller.signal, cache: 'no-store' })
        if (response.ok) {
          const { data } = await response.json()
          if (data?.company_id === companyId) settings = salaryDefaults(data)
        }
      } finally {
        if (!controller.signal.aborted) setResult({ id: companyId, settings })
      }
    }
    void read(id).catch(() => { /* The null result exposes the failure to the form. */ })
    return () => controller.abort()
  }, [id])
  return id && result?.id === id ? result.settings : undefined
}
