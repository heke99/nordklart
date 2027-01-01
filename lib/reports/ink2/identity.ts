import { luhnValidate } from '@/lib/bankgiro/luhn'

/** INK2 for Swedish companies uses a ten-digit organisation number prefixed by 16. */
export function sruCompanyId(value: string | null | undefined): string | null {
  const match = /^(?:16)?(\d{6})-?(\d{4})$/.exec(value?.trim() ?? '')
  if (!match || Number(match[1][2]) < 2 || !luhnValidate(match[1] + match[2])) return null
  return '16' + match[1] + match[2]
}
