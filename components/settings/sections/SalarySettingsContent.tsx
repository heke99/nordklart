'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useCanWrite } from '@/lib/hooks/use-can-write'
import { useSalaryDefaults } from '@/lib/hooks/use-salary-defaults'
import { salaryDefaults, type SalaryDefaults } from '@/lib/salary/defaults'
import { useTranslations } from 'next-intl'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { PageHeader } from '@/components/ui/page-header'
import { TaxTableStatus } from '@/components/salary/TaxTableStatus'

export function SalarySettingsContent() {
  const t = useTranslations('settings_salary')
  const defaults = useSalaryDefaults()
  if (!defaults) return <p role="status">{t(defaults === null ? 'load_error' : 'loading')}</p>
  return <SettingsForm initial={defaults} />
}

function SettingsForm({initial}: {initial: SalaryDefaults}) {
  const t = useTranslations('settings_salary')
  const { canWrite } = useCanWrite()
  const [values, setValues] = useState(initial)
  const [status, setStatus] = useState<'saving' | 'saved' | 'error' | 'idle'>('idle')
  function change(patch: Partial<SalaryDefaults>) {
    setStatus('idle')
    setValues(current => ({ ...current, ...patch }))
  }
  async function save() {
    if (!canWrite || status === 'saving') return
    setStatus('saving')
    try {
      const response = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          salary_vacation_rule: values.vacation_rule,
          salary_semestertillagg_rate: values.semestertillagg_rate,
          default_voucher_series_per_source_type: {salary_payment: values.voucher_series},
        })
      })
      const saved = response.ok && salaryDefaults((await response.json()).data)
      if (!saved || saved.voucher_series !== values.voucher_series || saved.vacation_rule !== values.vacation_rule ||
          saved.semestertillagg_rate !== values.semestertillagg_rate) {
        setStatus('error')
        return
      }
      setValues(saved)
      setStatus('saved')
    } catch {
      setStatus('error')
    }
  }
  return (
    <div className="space-y-8">
      <PageHeader title={t('title')} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('accounting_heading')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="voucher_series" className="text-sm font-medium">{t('voucher_series_label')}</label>
            <select className="flex h-9 w-full max-w-xs rounded-md border border-input bg-transparent px-3 py-1 text-sm" id="voucher_series" disabled={!canWrite || status === 'saving'} value={values.voucher_series} onChange={e => change({voucher_series: e.target.value})}>
              <option value="A">{t('voucher_series_a')}</option>
              <option value="L">{t('voucher_series_l')}</option>
              {Array.from('BCDEFGHIJKMNOPQRSTUVWXYZ', letter => <option key={letter} value={letter}>{letter}</option>)}
            </select>
            <p className="text-xs text-muted-foreground">
              {t('voucher_series_help')}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('tax_tables_heading')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <TaxTableStatus />
          <p className="text-xs text-muted-foreground">
            {t('tax_tables_help')}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('vacation_heading')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="vacation_rule" className="text-sm font-medium">{t('vacation_rule_label')}</label>
            <select className="flex h-9 w-full max-w-xs rounded-md border border-input bg-transparent px-3 py-1 text-sm" id="vacation_rule" disabled={!canWrite || status === 'saving'} value={values.vacation_rule} onChange={e => change({vacation_rule: e.target.value as SalaryDefaults['vacation_rule']})}>
              <option value="procentregeln">{t('vacation_rule_percentage')}</option>
              <option value="sammaloneregeln">{t('vacation_rule_same_pay')}</option>
              <option value="none">{t('vacation_rule_none')}</option>
            </select>
          </div>
          <div className="space-y-2">
            <label htmlFor="vacation_supplement" className="text-sm font-medium">{t('vacation_supplement_label')}</label>
            <select className="flex h-9 w-full max-w-xs rounded-md border border-input bg-transparent px-3 py-1 text-sm" id="vacation_supplement" disabled={!canWrite || status === 'saving'} value={values.semestertillagg_rate} onChange={e => change({semestertillagg_rate: e.target.value === '0.008' ? 0.008 : 0.0043})}>
              <option value="0.0043">{t('vacation_supplement_min')}</option>
              <option value="0.008">{t('vacation_supplement_cba')}</option>
            </select>
            <p className="text-xs text-muted-foreground">
              {t('vacation_supplement_help')}
            </p>
          </div>
        </CardContent>
      </Card>

      {canWrite && (
        <div className="space-y-2">
          <Button type="button" disabled={status === 'saving'} onClick={save}>{t('save')}</Button>
          <p role="status">{status === 'idle' ? '' : t(status)}</p>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('info_heading')}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-sm text-muted-foreground space-y-2">
            <p>{t('info_payroll_scope')}</p>
            <p>
              {t.rich('info_current_year', {
                strong: (chunks) => <strong>{chunks}</strong>,
              })}
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
