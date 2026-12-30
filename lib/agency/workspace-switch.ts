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

// A server action can regenerate the entire directory after setting a cookie.
// Only announce a switch once the handler confirms the requested company.
export async function selectWorkspaceCompany(companyId: string): Promise<{ error?: string }> {
  const response = await fetch('/agency/clients/switch', {
    method: 'POST',
    mode: 'same-origin',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ companyId }),
  })
  const data = await response.json().catch(() => null)
  if (response.ok && data?.companyId === companyId) return {}
  if (response.status === 403 && data?.code === 'company_denied') {
    return { error: 'Du har inte tillgång till detta företag.' }
  }
  return { error: 'Det gick inte att byta företag. Försök igen.' }
}
