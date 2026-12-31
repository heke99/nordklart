import type { FeatureAccessResult } from '@/lib/platform/entitlements'

// These identifiers select the offer. Only the company's operations
// decision establishes access, including grants and pending provisioning.
export const bankgiroOfferCodes: readonly string[] = ['addon_bankgiro_operations', 'bankgiro_addon_monthly']

export function isBankgiroOffer(code: string) {
  return bankgiroOfferCodes.includes(code)
}

export function bankgiroPurchaseProblem(access: FeatureAccessResult) {
  if (access.allowed) return { status: 409, message: 'Bankgiro är redan aktivt för företaget.' }
  switch (access.reason) {
    case 'missing_entitlement':
    case 'expired':
      return null
    case 'provisioning_pending':
      return { status: 409, message: 'Företaget har redan Bankgiro. Kontrollera ansökan och leverantörens aktivering innan du använder tjänsten.' }
    case 'unauthorized':
      return { status: 403, message: 'Du saknar behörighet att kontrollera Bankgiro.' }
    case 'disabled':
      return { status: 409, message: 'Bankgiroåtkomsten är avstängd. Kontakta Nordklart.' }
    default:
      return { status: 503, message: 'Bankgiroåtkomsten kunde inte kontrolleras. Försök igen senare.' }
  }
}
