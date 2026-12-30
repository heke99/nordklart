import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'

export async function readChangeTarget(service: SupabaseClient, versionId: string) {
  const { data: target, error } = await service
    .from('platform_plan_versions')
    .select(`
      id, stripe_price_id, stripe_product_id, stripe_tax_behavior, status,
      price_excl_vat, vat_rate, currency, billing_interval,
      plan:plan_id(status, product:product_id(status, product_type, stripe_tax_code))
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
