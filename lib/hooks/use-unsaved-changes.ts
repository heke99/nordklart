'use client'

import { useEffect } from 'react'

/** In addition to unloads, opt in to protecting same-tab links in the App Router. */
export function useUnsavedChanges(isDirty: boolean, leaveMessage?: string) {
  useEffect(() => {
    if (!isDirty) return

    const unload = (e: BeforeUnloadEvent) => e.preventDefault()
    const click = (e: MouseEvent) => {
      if (!leaveMessage || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
      const link = e.target instanceof Element ? e.target.closest('a[href]') : null
      if (!(link instanceof HTMLAnchorElement) || (link.target && link.target !== '_self') || link.hasAttribute('download')) return
      if (link.origin !== location.origin || (link.pathname === location.pathname && link.search === location.search)) return
      if (!window.confirm(leaveMessage)) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    const navigation = (window as Window & { navigation?: EventTarget }).navigation
    const traverse = (e: Event) => {
      if (leaveMessage && e.cancelable && (e as Event & { navigationType: string }).navigationType === 'traverse'
        && !window.confirm(leaveMessage)) e.preventDefault()
    }

    window.addEventListener('beforeunload', unload)
    if (leaveMessage) {
      document.addEventListener('click', click, true)
      navigation?.addEventListener('navigate', traverse)
    }
    return () => {
      window.removeEventListener('beforeunload', unload)
      document.removeEventListener('click', click, true)
      navigation?.removeEventListener('navigate', traverse)
    }
  }, [isDirty, leaveMessage])

  return () => !isDirty || !leaveMessage || window.confirm(leaveMessage)
}
