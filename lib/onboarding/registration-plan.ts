export type RegistrationPlan = {
  planVersionId: string
  planCode: string
  name: string
  priceLabel: string
  audienceType: string
}

export function registrationSelection(
  workspace: 'company' | 'agency',
  requestedVersion: string,
  intent: string,
  plan: RegistrationPlan | null,
) {
  const matched = requestedVersion && plan?.planVersionId === requestedVersion &&
    (plan.audienceType === workspace || plan.audienceType === 'both') ? plan : null
  return {
    selectedPlan: matched,
    onboardingIntent: workspace === 'agency' ? 'agency'
      : intent === 'agency' || intent === 'byra' || intent.startsWith('agency_') || (requestedVersion && !matched)
        ? 'company' : intent,
    selectedPlanCode: matched?.planCode,
    selectedPlanVersionId: matched?.planVersionId,
  }
}
