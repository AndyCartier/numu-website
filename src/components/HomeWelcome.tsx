'use client'

import { useEffect, useState } from 'react'
import NumuName from '@/components/eggs/NumuName'

export default function HomeWelcome() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let active = true
    const minimum = new Promise(resolve => setTimeout(resolve, 800))
    const fonts = document.fonts?.ready.catch(() => undefined) ?? Promise.resolve()
    const limit = new Promise(resolve => setTimeout(resolve, 2500))
    Promise.race([Promise.all([minimum, fonts]), limit]).then(() => { if (active) setReady(true) })
    return () => { active = false }
  }, [])

  return (
    <section className="numu-brand-welcome" aria-label="Welcome to NUMU">
      <div className="numu-welcome-lockup">
        <p className="font-display numu-welcome-wordmark">NUMU</p>
        <NumuName variant="welcome" />
      </div>
      <p className="font-sans numu-welcome-origin">Grown in Dubai.</p>
      <p className="font-sans numu-welcome-line">Mycelium, material and a new way to make.</p>
      <div className="numu-welcome-loading" data-ready={ready || undefined} aria-hidden="true"><span /></div>
      <a className="numu-welcome-enter font-sans" href="#fold-introduction">Discover FOLD <span aria-hidden>↓</span></a>
    </section>
  )
}
