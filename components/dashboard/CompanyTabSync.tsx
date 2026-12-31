'use client'

import { listenForCompanySwitch } from '@/lib/company/switch-channel'
import { useEffect } from 'react'
import { useCompany } from '@/contexts/CompanyContext'

/**
 * CompanyTabSync — cross-tab active company enforcement.
 *
 * Mounted once inside the dashboard layout (via CompanyProvider), this
 * component tracks changes to the active company in other tabs. It has
 * three layers:
 *
 *   1. BroadcastChannel('nordklart-company-switch')
 *      When the user switches company in one tab, every other live tab
 *      receives the message and hard-reloads if its current company differs
 *      from the broadcasted one.
 *
 *   2. visibilitychange
 *      Catches tabs that were hidden/minimized during a switch. On focus,
 *      the tab checks /api/company/current and reloads on mismatch.
 *
 *   3. pageshow with event.persisted === true
 *      Catches tabs restored from the browser's bfcache (back/forward
 *      navigation). bfcache literally freezes the DOM and JS state, so
 *      neither BroadcastChannel nor visibilitychange fires. pageshow is the
 *      only reliable signal and is guaranteed to fire on bfcache restore.
 *
 * All three layers converge on the same action: window.location.assign('/app')
 * — a hard navigation that wipes React state, the router cache, in-flight
 * requests, blob URLs, and every other in-tab leak vector.
 *
 * A tab without a current company also listens for a new selection.
 */
export default function CompanyTabSync() {
  const { company } = useCompany()
  const currentCompanyId = company?.id ?? null

  useEffect(() => {
    const hardReload = () => {
      window.location.assign('/app')
    }

    // Focus and bfcache restoration can overlap. A slower response must
    // never undo a later check or a confirmed selection from another tab.
    let pending: AbortController | undefined
    const cancelCheck = () => {
      pending?.abort()
      pending = undefined
    }

    // Layer 1: BroadcastChannel — live cross-tab sync
    const unsubscribe = listenForCompanySwitch(incomingId => {
      cancelCheck()
      if (incomingId !== currentCompanyId) hardReload()
    })

    // Layer 2: visibilitychange — on focus, verify against server
    const checkServer = async () => {
      cancelCheck()
      const check = new AbortController()
      pending = check
      try {
        const res = await fetch('/api/company/current', {
          cache: 'no-store',
          credentials: 'same-origin',
          signal: check.signal,
        })
        if (!res.ok) return
        const data = (await res.json()) as { companyId?: unknown } | null
        // Explicit null means no active company. An absent, blank or malformed
        // value cannot establish a change and must not interrupt the user.
        const id = data?.companyId
        if (id !== null && (typeof id !== 'string' || !id.trim())) return
        if (!check.signal.aborted && id !== currentCompanyId) {
          hardReload()
        }
      } catch {
        // Interrupted checks and offline tabs retry on the next focus.
      } finally {
        if (pending === check) pending = undefined
      }
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkServer()
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)

    // Layer 3: pageshow (persisted === true) — bfcache restore
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        void checkServer()
      }
    }
    window.addEventListener('pageshow', handlePageShow)

    return () => {
      cancelCheck()
      unsubscribe()
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('pageshow', handlePageShow)
    }
  }, [currentCompanyId])

  return null
}
