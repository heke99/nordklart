// Plan prices are stored with two decimal places. Show both decimals if
// either is significant, without rounding fractional amounts to whole kronor.
export function planMoney(value: number, currency: string) {
  const decimals = Number.isInteger(value) ? 0 : 2
  return new Intl.NumberFormat('sv-SE', {
    style: 'currency', currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals,
  }).format(value)
}

export function planIntervalSuffix(interval: string) {
  if (interval === 'month') return '/mån'
  if (interval === 'year') return '/år'
  return ''
}
