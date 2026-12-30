import { describe, expect, it } from 'vitest'
import { classifyAssetCandidate } from '../asset-classification-engine'
import type { EntityContext } from '../types'
import { CreateTransactionSchema, UpdateTransactionTitleSchema } from '@/lib/api/schemas'

const context: EntityContext = {
  entityType:'aktiebolag', accountingFramework:'k2', industryCode:'general', isVatRegistered:true,
  fiscalYearStart:'2026-01-01', fiscalYearEnd:'2026-12-31',
}

describe('asset classification and transaction titles', () => {
  it.each(['Mobiltelefon','Mobilabonnemang','Taklampa', 'Biljett', 'Databilaga'])(
    'does not match short words inside %s', description => {
      expect(classifyAssetCandidate({description,amountExVat:125},context)?.decision).toBe('expense')
    })
  it('does not reintroduce vehicle on a high-value phone',()=>{
    expect(classifyAssetCandidate({description:'Mobiltelefon',amountExVat:40000},context)?.suggestedAsset?.category).toBe('equipment')
  })
  it.each([['Bil','vehicle'],['Köp av lastbil','vehicle'],['Leasingbil','vehicle'],['Takbyte','building'],['Reparation av tak','building']])(
    'preserves review of %s', (description,category) => {
      expect(classifyAssetCandidate({description,amountExVat:125},context)?.suggestedAsset?.category).toBe(category)
    })
  it('trims descriptions and rejects whitespace for both creation and edit', () => {
    for (const schema of [CreateTransactionSchema,UpdateTransactionTitleSchema]) {
      const row = { date:'2026-01-20',amount:-125,currency:'SEK' }
      expect(schema.safeParse({...row,description:'   '}).success).toBe(false)
      expect(schema.parse({...row,description:'  Netto  '}).description).toBe('Netto')
    }
  })
})
