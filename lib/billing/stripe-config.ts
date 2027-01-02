type Env = Record<string, string | undefined>

export function stripeKeyMode(env: Env) {
  const match = /^(?:sk|rk)_(live|test)_\S+$/.exec(env.STRIPE_SECRET_KEY?.trim() ?? '')
  return match?.[1] === 'live' ? 'live' : match?.[1] === 'test' ? 'test' : null
}

export function stripeAutomaticTaxConfigured(env: Env) {
  const mode = env.STRIPE_TAX_MODE?.trim().toLowerCase() || 'automatic'
  return env.STRIPE_TAX_ENABLED?.trim().toLowerCase() === 'true' && mode === 'automatic'
}

// The signed event grants access. Never start a payment when the app
// cannot verify its completion. This checks configuration, not delivery.
export function stripeCheckoutMode(env: Env) {
  if (!/^whsec_\S+$/.test(env.STRIPE_WEBHOOK_SECRET?.trim() ?? '')) return null
  return stripeAutomaticTaxConfigured(env) ? stripeKeyMode(env) : null
}
