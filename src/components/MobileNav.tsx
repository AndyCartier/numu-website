'use client'
import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { PRIMARY_NAV_LINKS } from '@/lib/navigation'
export default function MobileNav({ dark = false, home = false }: { dark?: boolean; home?: boolean }) {
  const menu = useRef<HTMLDetailsElement>(null)
  // Close when tapping anywhere outside the open menu.
  useEffect(() => {
    const close = (event: PointerEvent) => {
      const el = menu.current
      if (el?.open && !el.contains(event.target as Node)) el.open = false
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [])
  return <details ref={menu} className={`mobile-navigation${dark ? ' mobile-navigation-dark' : ''}`} onKeyDown={event => { if (event.key === 'Escape' && menu.current) { menu.current.open = false; menu.current.querySelector('summary')?.focus() } }}>
    <summary aria-label="Open navigation menu">Menu <svg aria-hidden="true" width="18" height="10" viewBox="0 0 18 10"><path d="M0 1h18M0 9h18" stroke="currentColor" strokeWidth="1.4"/></svg></summary>
    <nav aria-label="Mobile navigation">
      <Link href="/design-your-tile" className="tile-menu" data-tile-entry="menu" onClick={() => { if (menu.current) menu.current.open = false }}>Design your tile <span aria-hidden="true">→</span></Link>
      {[{href:home ? '#main-content' : '/',label:'Home'},...PRIMARY_NAV_LINKS.map(link => ({...link, href:home ? `#chapter-${link.id}` : link.href})),{href:home ? '#contact' : '/#contact',label:'Contact'}].map(link => <Link key={link.href} href={link.href} onClick={() => { if(menu.current) menu.current.open=false }}>{link.label}<span aria-hidden>{home ? '↓' : '↗'}</span></Link>)}
    </nav>
  </details>
}
