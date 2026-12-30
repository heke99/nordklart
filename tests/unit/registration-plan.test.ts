import { it, expect } from 'vitest'
import { registrationSelection } from '@/lib/onboarding/registration-plan'

it.each(['company', 'agency'] as const)(
  'F85 binds the verified %s plan to the matching workspace only',
  (audienceType) => {
    const plan = {
      name: 'Start',
      priceLabel: '799',
      planVersionId: 'v1',
      audienceType,
      planCode: audienceType + '_start',
    }
    const other = audienceType === 'agency' ? 'company' : 'agency'
    expect(registrationSelection(audienceType, 'v1', audienceType, plan).selectedPlanVersionId).toBe('v1')
    expect(registrationSelection(other, 'v1', audienceType, plan)).toEqual({
      selectedPlan: null,
      onboardingIntent: other,
      selectedPlanCode: undefined,
      selectedPlanVersionId: undefined,
    })
    expect(registrationSelection(audienceType, 'v2', audienceType, plan).selectedPlan).toBeNull()
  },
)
