import { describe, expect, it, vi } from 'vitest'
import { emptyResult } from '@/extensions/general/invoice-inbox/lib/extract-invoice-fields'
import { tools } from '../server'

const append = vi.hoisted(() => vi.fn())
vi.mock('@/lib/processing-history/append', () => ({ appendProcessingHistory: append }))

describe('nordklart_set_inbox_extracted_data', () => {
  const tool = tools.find(t => t.name === 'nordklart_set_inbox_extracted_data')!
  function setup(changed: boolean) {
    const db = {
      from: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn()
        .mockResolvedValueOnce({ data: { id: 'item', company_id: 'company', status: 'error' } })
        .mockResolvedValueOnce({ data: changed ? { id: 'item' } : null }),
    }
    const run = () => tool.execute(
      { inbox_item_id: 'item', extracted_data: emptyResult() }, 'company', 'user', db as never,
    )
    return { run, db }
  }

  it('clears errors atomically without creating a second history record', async () => {
    const { run, db } = setup(true)
    await run()
    expect(db.update).toHaveBeenCalledWith(expect.objectContaining({
      status: 'received', error_message: null, extraction_skipped: false,
      extracted_data: expect.objectContaining({ confidence: 0.95 }),
    }))
    expect(db.is).toHaveBeenCalledWith('created_journal_entry_id', null)
    expect(db.is).toHaveBeenCalledWith('created_supplier_invoice_id', null)
    expect(append).not.toHaveBeenCalled()
  })

  it('rejects a write lost to concurrent booking', async () => {
    await expect(setup(false).run()).rejects.toThrow('changed during extraction')
  })
})
