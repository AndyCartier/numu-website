'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { isReading, mayInvite } from './inviteRules'
import { useMotionAllowed } from './useMotionAllowed'

const KEY = 'numu-tile-invite'
const FORMS = '#fold-enquiry form, #contact form, #investor-request form, .numu-kit form'
const CONTACT = 'a[href*="#fold-enquiry"], a[href*="#contact"], a[href^="mailto:"], a[href^="https://wa.me/"]'
const OVERLAYS = 'dialog[open], .collection-dialog, .mobile-navigation[open], [role="dialog"]'

const formInView = () => [...document.querySelectorAll(FORMS)].some(f => { const r = f.getBoundingClientRect(); return r.height > 0 && r.top < innerHeight && r.bottom > 0 })
const cookieQuestion = () => !!document.querySelector('.numu-consent')

/**
 * A quiet invitation in the corner after a while of reading about FOLD. Once per visitor. It never takes focus, never
 * covers a form or the cookie question, and never comes after a click towards FOLD's own contact.
 * `within`: only time spent on this section counts (the home page).
 */
export default function TileInviteCard({ within }: { within?: string }) {
  const [state, setState] = useState<'waiting' | 'shown' | 'away' | 'gone'>('waiting')
  const motion = useMotionAllowed()
  const over = state === 'gone'

  useEffect(() => {
    if (over) return
    let seenBefore = false
    try { seenBefore = localStorage.getItem(KEY) !== null } catch { /* Storage is optional. */ }
    if (seenBefore) return
    let seconds = 0, lastScroll = -Infinity, formTouched = false, contactClicked = false, shown = false
    const remember = () => { try { localStorage.setItem(KEY, '1') } catch { /* Storage is optional. */ } }
    const onScroll = () => { lastScroll = performance.now() }
    const stop = () => { if (shown) setState('gone') }
    const onForm = (e: Event) => { if (e.target instanceof Element && e.target.closest('form')) { formTouched = true; stop() } }
    const onClick = (e: MouseEvent) => { if (e.target instanceof Element && e.target.closest(CONTACT)) { contactClicked = true; stop() } }
    const tick = setInterval(() => {
      const section = within ? document.querySelector(within)?.getBoundingClientRect() : null
      const inFold = !within || (!!section && section.top < innerHeight / 2 && section.bottom > innerHeight / 2)
      if (shown) {
        setState(s => s === 'gone' ? s : formInView() || cookieQuestion() || !!document.querySelector(OVERLAYS) || !inFold ? 'away' : 'shown')
        return
      }
      if (isReading({ visible: document.visibilityState === 'visible', inFold, sinceScroll: (performance.now() - lastScroll) / 1000 })) seconds += 1
      if (inFold && mayInvite({ seconds, seenBefore, formTouched, contactClicked, cookieQuestion: cookieQuestion(), formInView: formInView(), overlayOpen: !!document.querySelector(OVERLAYS) })) {
        shown = true
        remember()
        setState('shown')
      }
    }, 1000)
    addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('focusin', onForm)
    document.addEventListener('input', onForm)
    document.addEventListener('click', onClick)
    return () => {
      clearInterval(tick)
      removeEventListener('scroll', onScroll)
      document.removeEventListener('focusin', onForm)
      document.removeEventListener('input', onForm)
      document.removeEventListener('click', onClick)
    }
  }, [over, within])

  if (state === 'waiting' || state === 'gone') return null
  return (
    <aside className="tile-card" aria-label="Design your tile" data-away={state === 'away' || undefined} inert={state === 'away'}>
      <Link href="/design-your-tile" className="tile-card-link" data-tile-entry="fold-card">
        <span className="tile-card-media" aria-hidden="true">
          {motion
            ? <video src="/tile-designer/invite/card-loop.mp4" poster="/tile-designer/invite/card-poster.webp" muted loop autoPlay playsInline tabIndex={-1} disablePictureInPicture />
            // eslint-disable-next-line @next/next/no-img-element
            : <img src="/tile-designer/invite/card-poster.webp" alt="" width={240} height={240} />}
        </span>
        <span className="tile-card-copy">
          <span>Want your own pattern?</span>
          <strong className="font-display">Design your tile <span aria-hidden="true">→</span></strong>
        </span>
      </Link>
      <button type="button" onClick={() => setState('gone')} aria-label="Close this invitation">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M1 1l12 12M13 1L1 13" /></svg>
      </button>
    </aside>
  )
}
