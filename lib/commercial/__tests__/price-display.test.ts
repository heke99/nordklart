import { expect, it } from 'vitest'

it('F09 reuses SEK formatters across 50 price page renders without mixing currencies or precision', async () => {
  const Native = Intl.NumberFormat
  let builds = 0
  Intl.NumberFormat = new Proxy(Native, {
    construct(target, args) {
      builds++
      return Reflect.construct(target, args)
    },
  })
  try {
    const { planMoney } = await import('../price-display')
    const prices = [0, 100, 199.5, 200, 300, 349.01, 2495]
    const formatted = Array.from({ length: 50 }, () =>
      prices.map(value => planMoney(value, 'SEK').replace(/\s/g, ' ')))
    const sekBuilds = builds
    expect(formatted[49]).toEqual(['0 kr', '100 kr', '199,50 kr', '200 kr', '300 kr', '349,01 kr', '2 495 kr'])
    expect(planMoney(199.5, 'EUR').replace(/\s/g, ' ')).toBe('199,50 €')
    expect(planMoney(199, 'SEK').replace(/\s/g, ' ')).toBe('199 kr')
    expect(sekBuilds).toBeLessThanOrEqual(2)
  } finally {
    Intl.NumberFormat = Native
  }
})
