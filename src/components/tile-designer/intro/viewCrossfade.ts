'use client'

/**
 * Cross-fade between the stage's views (close up, a room, the visitor's wall) with a same-document view
 * transition: the browser keeps a still of the outgoing view, so its WebGL context is released at once and
 * only one context is ever alive. The still fades out over the incoming view, which makes its own entrance
 * (td-reveal in td-motion.css). Opacity and transform only; the tabs and the wall label swap at once above it.
 *
 *   crossfadeView(() => setView(v))
 *
 * Falls back to a plain update (the incoming view still fades in) when the browser has no view transitions,
 * under prefers-reduced-motion, below 1024px (the phone stage scrolls and sticks, which a still cannot follow)
 * and when the page is hidden.
 */
import { flushSync } from 'react-dom'

type ViewTransitionLike = { finished: Promise<void> }
type DocWithVT = Document & { startViewTransition?: (update: () => void) => ViewTransitionLike }

const RUNNING = 'td-vt-run'

export function crossfadeView(update: () => void) {
  if (typeof document === 'undefined') { update(); return }
  const doc = document as DocWithVT
  const ok = typeof doc.startViewTransition === 'function'
    && document.visibilityState === 'visible'
    && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    && window.matchMedia('(min-width: 1024px)').matches
    && !document.documentElement.classList.contains(RUNNING)
  if (!ok) { update(); return }
  const root = document.documentElement
  root.classList.add(RUNNING)
  try {
    const vt = doc.startViewTransition!(() => { flushSync(update) })
    vt.finished.catch(() => {}).finally(() => root.classList.remove(RUNNING))
  } catch {
    root.classList.remove(RUNNING)
    update()
  }
}
