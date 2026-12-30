import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'

export async function readChangeTarget(service: SupabaseClient, versionId: string, companyId?: string) {
  const { data: target, error } = await service
    .from('platform_plan_versions')
    .select(`
      id, stripe_price_id, stripe_product_id, stripe_tax_behavior, status,
      price_excl_vat, vat_rate, currency, billing_interval,
      plan:plan_id(status, is_public, audience_type, product:product_id(status, product_type, stripe_tax_code))
    `)
    .eq('id', versionId)
    .eq('status', 'active')
    .maybeSingle()
  if (error) throw new Error('Målplanen kunde inte kontrolleras. Försök igen senare.')
  const plan = Array.isArray(target?.plan) ? target.plan[0] : target?.plan
  const product = Array.isArray(plan?.product) ? plan.product[0] : plan?.product
  if (!target || plan?.status !== 'active' || product?.status !== 'active' ||
      product.product_type !== 'subscription' || !['month', 'year'].includes(target.billing_interval)) {
    throw new Error('Målplanen saknar ett aktivt abonnemangspris.')
  }
  // The target may have changed audience since the customer selected it.
  // Match checkout and the public catalogue when reviewing a specific buyer.
  if (companyId !== undefined) {
    const { data: agency, error: agencyError } = await service
      .from('agencies').select('id').eq('company_id', companyId).maybeSingle()
    if (agencyError) throw new Error('Företagets abonnemangstyp kunde inte kontrolleras. Försök igen senare.')
    if (plan.is_public !== true || !['both', agency ? 'agency' : 'company'].includes(plan.audience_type)) {
      throw new Error('Målplanen är inte tillgänglig för det här företaget.')
    }
  }
  return {
    priceId: target.stripe_price_id,
    productId: target.stripe_product_id,
    versionId: target.id,
    amount: target.price_excl_vat,
    vatRate: target.vat_rate,
    currency: target.currency,
    interval: target.billing_interval,
    taxCode: product.stripe_tax_code,
    taxBehavior: target.stripe_tax_behavior,
  }
}

/** A retired price can remain contractual. Do not substitute today's active version. */
export async function verifyCurrentPrice(service: SupabaseClient, versionId: string | null, remotePriceId: string) {
  const change = 'Abonnemangets nuvarande pris behöver stämmas av med Stripe före planbytet.'
  if (!versionId) throw new Error(change)
  const { data, error } = await service.from('platform_plan_versions')
    .select('stripe_price_id').eq('id', versionId).maybeSingle()
  if (error || data?.stripe_price_id !== remotePriceId) throw new Error(change)
}
