import type { SupabaseClient } from '@supabase/supabase-js'
import type { Asset, CreateJournalEntryInput, JournalEntry } from '@/types'
import { resolveSeriesFromSettings } from '@/lib/bookkeeping/engine'
import { eventBus } from '@/lib/events'
import { createServiceClient } from '@/lib/supabase/server'
import { AssetInputError } from './amounts'

export async function commitAssetDisposal(
  supabase: SupabaseClient,
  companyId: string,
  userId: string,
  plan: CreateJournalEntryInput,
  asset: Asset,
  fields: Pick<Asset, 'disposed_at' | 'disposed_proceeds' | 'disposed_proceeds_vat' |
    'disposed_vat_treatment' | 'jamkning_amount' | 'jamkning_remaining_months' |
    'jamkning_total_months' | 'jamkning_original_input_vat'>,
  accumulated: number,
): Promise<{ asset: Asset; disposal_entry: JournalEntry }> {
  const series = await resolveSeriesFromSettings(supabase, companyId, 'manual')
  const { data, error } = await createServiceClient().rpc('commit_asset_disposal', {
    p_company_id: companyId,
    p_actor_user_id: userId,
    p_asset_id: asset.id,
    p_expected_updated_at: asset.updated_at,
    p_expected_accumulated: accumulated,
    p_journal: { ...plan, source_id: asset.id, voucher_series: series },
    p_disposal: fields,
  })
  if (error) {
    if (error.details?.includes('CONFLICT')) throw new AssetInputError('Tillgången har ändrats. Ladda om sidan.', 'CONFLICT')
    if (error.details?.includes('PERIOD_LOCKED')) throw new AssetInputError('Kontrollera datum och periodlås.', 'PERIOD_LOCKED')
    if (error.details?.includes('VALIDATION_ERROR')) throw new AssetInputError('Kontrollera belopp och datum för inköp och bokförda avskrivningar.')
    if (error.details?.includes('ACCOUNTS_NOT_IN_CHART')) throw new AssetInputError('Kontrollera att alla konton finns i kontoplanen.')
    throw error
  }
  await eventBus.emit({
    type: 'journal_entry.committed',
    payload: { entry: data.disposal_entry, companyId, userId },
  })
  return data
}
