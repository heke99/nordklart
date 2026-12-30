'use client'

import type { ReactNode } from 'react'
import { NextIntlClientProvider } from 'next-intl'
import sv from '@/messages/sv.json'
import en from '@/messages/en.json'
import { DEFAULT_LOCALE, isLocale, type Locale } from './config'

// Ship the two public dictionaries in cacheable JS. Passing the whole
// dictionary through the root layout serializes it on every page request.
const dictionaries = { sv, en } satisfies Record<Locale, object>

export function ClientIntlProvider({ locale, timeZone, now, children }: {
  locale: string
  timeZone: string
  now: Date
  children?: ReactNode
}) {
  const language = isLocale(locale) ? locale : DEFAULT_LOCALE
  return (
    <NextIntlClientProvider locale={language} timeZone={timeZone} now={now} messages={dictionaries[language]}>
      {children}
    </NextIntlClientProvider>
  )
}
