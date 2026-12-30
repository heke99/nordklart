type SwitchResult = { error?: string; unconfirmed?: boolean }

// One coordinator per rendered list. Hold it through successful navigation
// so a second row cannot overwrite the selected company before page unload.
export function createWorkspaceSwitch(
  switchCompany: (companyId: string) => Promise<SwitchResult>,
  setPending: (companyId: string | null) => void,
) {
  let switching = false
  return async (companyId: string) => {
    if (switching) return null
    switching = true
    setPending(companyId)
    let result: SwitchResult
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
export async function selectWorkspaceCompany(companyId: string): Promise<SwitchResult> {
  // The timeout covers both headers and body. A client abort does not
  // establish whether the write committed, so never retry automatically.
  try {
    const response = await fetch('/agency/clients/switch', {
      method: 'POST',
      mode: 'same-origin',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId }),
      signal: AbortSignal.timeout(45_000),
    })
    if (response.status >= 400 && response.status < 500) {
      if (response.status === 401) return { error: 'Logga in igen.' }
      if (response.status === 403) {
        const data = await response.json().catch(() => null)
        if (data?.code === 'company_denied') return { error: 'Du har inte tillgång till detta företag.' }
      }
      return { error: 'Det gick inte att byta företag. Försök igen.' }
    }
    if (response.status === 200 && (await response.json())?.companyId === companyId) return {}
  } catch {
    // The preference may have been committed before the response was lost.
  }

  // Read only the explicit selection, never a fallback from the directory.
  // A timed-out POST needs a fresh deadline for this single confirmation.
  try {
    const selection = await fetch('/api/company/selection', {
      method: 'GET', mode: 'same-origin', redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(5_000),
    })
    if (selection.status === 200 && (await selection.json())?.companyId === companyId) return {}
  } catch {
    // Leave the choice of retrying to the user.
  }
  return {
    unconfirmed: true,
    error: 'Kunde inte bekräfta bolagsvalet. Kontrollera aktivt företag innan du arbetar vidare. Försök igen om det behövs.',
  }
}
