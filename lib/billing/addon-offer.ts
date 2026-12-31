import { bankgiroOfferCodes, isBankgiroOffer } from './bankgiro-offer'

// These offers grant features. Additional subscriptions for the same
// service do not increase a capacity limit, unlike seats or payroll packs.
export function isFeatureAddon(planCode: string) {
  return planCode === 'addon_ai_automation' || planCode === 'addon_api_webhooks' || isBankgiroOffer(planCode)
}

export function equivalentAddonCodes(planCode: string) {
  return isBankgiroOffer(planCode) ? bankgiroOfferCodes : [planCode]
}
