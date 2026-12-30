export const MAX_TRIAL_DAYS = 730

export function validTrialDays(days: number) {
  return Number.isInteger(days) && days >= 0 && days <= MAX_TRIAL_DAYS
}
