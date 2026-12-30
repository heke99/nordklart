/** Supported file layouts only. These checks do not confirm account ownership. */
export function salaryAccount(clearingInput?: string | null, accountInput?: string | null) {
  const rawClearing = clearingInput?.trim()
  const rawAccount = accountInput?.trim()
  if (!rawClearing || !rawAccount || !/^(?:[1-9]\d{3}|8\d{3}[- ]?\d)$/.test(rawClearing)) return null
  if (!/^\d+(?:[- ]\d+)*$/.test(rawAccount)) return null

  const clearing = rawClearing.replace(/[- ]/g, '')
  let account = rawAccount.replace(/[- ]/g, '')
  // Some account displays include the four clearing digits in an 11-digit number.
  if (clearing.length === 4 && account.length === 11 && account.startsWith(clearing)) {
    account = account.slice(4)
  }
  if (!/^[0-9]{7,10}$/.test(account) || /^0+$/.test(account)) return null
  // The fifth digit of a Swedbank clearing occupies the first of ten LB positions.
  if (clearing.length === 5 && account.length !== 9) return null
  return { clearing, account }
}

export const invalidSalaryAccount = 'Ange giltigt clearingnummer och kontonummer tillsammans eller töm båda fälten.'
