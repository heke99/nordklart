// One coordinator per rendered list. Hold it through successful navigation
// so a second row cannot overwrite the selected company before page unload.
export function createWorkspaceSwitch(
  switchCompany: (companyId: string) => Promise<{ error?: string }>,
  setPending: (companyId: string | null) => void,
) {
  let switching = false
  return async (companyId: string) => {
    if (switching) return null
    switching = true
    setPending(companyId)
    let result: { error?: string }
    try {
      result = await switchCompany(companyId)
    } catch {
      result = { error: 'Försök igen.' }
    }
    if (result.error) {
      switching = false
      setPending(null)
    }
    return result
  }
}
