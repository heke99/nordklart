import { z } from 'zod'

export const inboxDate = z.iso.date().nullable()
const currencies = new Set(Intl.supportedValuesOf('currency'))
export const inboxCurrency = z.string().refine(value => currencies.has(value), 'Invalid ISO 4217 currency')
