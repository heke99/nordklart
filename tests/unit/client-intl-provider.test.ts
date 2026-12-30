import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { useLocale, useNow, useTimeZone, useTranslations } from 'next-intl'
import { expect, it } from 'vitest'
import { ClientIntlProvider } from '@/i18n/client-provider'

function Labels() {
  const t = useTranslations('common')
  return [useLocale(), t('save'), useTimeZone(), useNow().toISOString()].join('|')
}

it.each([['en', 'en|Save'], ['sv', 'sv|Spara'], ['unknown', 'sv|Spara']])(
  'renders %s with the request clock and time zone', (locale, expected) => {
    const now = new Date('2026-12-31T23:15:00Z')
    const html = renderToStaticMarkup(createElement(ClientIntlProvider, {
      locale, now, timeZone: 'Europe/Stockholm', children: createElement(Labels),
    }))
    expect(html).toBe(expected + '|Europe/Stockholm|' + now.toISOString())
  },
)
