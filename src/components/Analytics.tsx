'use client'

import Link from 'next/link'
import { useEffect, useSyncExternalStore } from 'react'
import { isMeasuredHost, readAnalyticsState, setAnalyticsChoice, setGoogleAnalytics, subscribeAnalyticsState } from '@/lib/analytics'

function useAnalyticsState() {
  return useSyncExternalStore(subscribeAnalyticsState, readAnalyticsState, () => null)
}

/** Loads Google Analytics on the public site. Visitors in Europe are asked first; nothing loads before a yes. */
export default function Analytics() {
  const state = useAnalyticsState()
  const measured = state !== null && isMeasuredHost(location.hostname)

  useEffect(() => {
    if (measured) setGoogleAnalytics(state === 'on')
  }, [measured, state])

  useEffect(() => {
    function onClick(event: MouseEvent) {
      const entry = event.target instanceof Element ? event.target.closest<HTMLElement>('a[data-tile-entry]')?.dataset.tileEntry : undefined
      if (entry) window.gtag?.('event', 'tile_entry', { entry })
      const href = event.target instanceof Element ? event.target.closest('a')?.href : undefined
      const method = href?.startsWith('mailto:') ? 'email' : href?.startsWith('https://wa.me/') ? 'whatsapp' : null
      if (method) window.gtag?.('event', 'contact_click', { method })
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])

  if (!measured || state !== 'ask') return null
  return (
    <aside className="numu-consent" aria-label="Analytics choice">
      <p>May we count your visit with Google Analytics? No ads. <Link href="/privacy#analytics">Details</Link></p>
      <div>
        <button type="button" onClick={() => setAnalyticsChoice('no')}>No</button>
        <button type="button" onClick={() => setAnalyticsChoice('yes')}>Yes</button>
      </div>
    </aside>
  )
}

/** The off switch on the privacy page. */
export function AnalyticsSwitch() {
  const state = useAnalyticsState()
  if (state === null) return null
  const on = state === 'on'
  return (
    <button type="button" className="shop-cta mt-5" aria-pressed={on} onClick={() => setAnalyticsChoice(on ? 'no' : 'yes')}>
      Analytics is {on ? 'on. Turn it off' : 'off. Turn it on'}
    </button>
  )
}
