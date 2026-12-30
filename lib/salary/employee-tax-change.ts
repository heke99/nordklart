const normalize = (name: unknown) => typeof name === 'string' ? name.trim().toLocaleLowerCase('sv-SE') : ''

// Secondary income and F-tax allow an absent table. Do not retain the old
// municipality's table for a later switch back to primary A-tax income.
export function clearObsoleteTable(previous: Record<string, unknown>, updates: Record<string, unknown>) {
  if ('tax_municipality' in updates && !('tax_table_number' in updates)
    && normalize(previous.tax_municipality) !== normalize(updates.tax_municipality)) {
    updates.tax_table_number = null
  }
}

/** A PATCH must not silently reuse the old municipality's tax table. */
export function taxChangeError(previous: Record<string, unknown>, changes: Record<string, unknown>) {
  const merged = { ...previous, ...changes }
  if (merged.f_skatt_status !== 'a_skatt' || merged.is_sidoinkomst) return null
  const changed = normalize(merged.tax_municipality) !== normalize(previous.tax_municipality)
  if (changed && !normalize(merged.tax_municipality)) {
    return { field: 'tax_municipality', message: 'Ange folkbokföringskommun för skattetabellen.' }
  }
  if (changed && !changes.tax_table_number) {
    return { field: 'tax_table_number', message: 'Välj skattetabell på nytt när du ändrar folkbokföringskommun.' }
  }
  if (!merged.tax_table_number) {
    return { field: 'tax_table_number', message: 'Skattetabell krävs för A-skatt vid huvudinkomst.' }
  }
  return null
}
