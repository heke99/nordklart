function priceFormatter(currency: string, decimals: number) {
  return new Intl.NumberFormat('sv-SE', {
    style: 'currency', currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals,
  })
}

// Keep the two common display formats, never a catalogue value or plan.
const wholeSek = priceFormatter('SEK', 0)
const fractionalSek = priceFormatter('SEK', 2)

export function planMoney(value: number, currency: string) {
  const whole = Number.isInteger(value)
  if (currency === 'SEK') return (whole ? wholeSek : fractionalSek).format(value)
  return priceFormatter(currency, whole ? 0 : 2).format(value)
}

export function planIntervalSuffix(interval: string) {
  if (interval === 'month') return '/mån'
  if (interval === 'year') return '/år'
  return ''
}
