import { expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { recordTaxDeclarationExport } from '@/lib/tax-declaration/adjustments'

it.each([
  ['sru_zip_draft', true, false],
  ['sru_zip', false, false],
  ['sru_zip', true, true],
] as const)('records %s only after successful insert (%s) and preserves review issues', async (format, saved, markExported) => {
  const mock = {
    from: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: saved ? { id: 'event' } : null }),
    update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
  }
  const id = await recordTaxDeclarationExport(mock as unknown as SupabaseClient, 'c', 'p', 'INK2', 'u', {
    format, projectId: 'project', filename: 'test.zip',
    readinessScore: 93, warningCount: 1, blockerCount: 0, validation: {},
  })
  expect(id).toBe(saved ? 'event' : null)
  expect(mock.insert).toHaveBeenCalledWith(expect.objectContaining({
    company_id: 'c', fiscal_period_id: 'p', tax_declaration_project_id: 'project', format,
  }))
  if (markExported) {
    expect(mock.update).toHaveBeenCalledWith({ status: 'exported' })
    expect(mock.eq).toHaveBeenCalledWith('company_id', 'c')
  } else expect(mock.update).not.toHaveBeenCalled()
})
