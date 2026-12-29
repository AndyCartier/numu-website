import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react'

let done = false
const waiting = new Set<() => void>()
/** Called when the live tile has drawn, or never will: the pictures further down the page may load. */
export function pageSettled() {
  done = true
  for (const tell of waiting) tell()
}
const watch = (tell: () => void) => { waiting.add(tell); return () => { waiting.delete(tell) } }

/** True once pictures below the first screen may load: the live tile has drawn, or this element is about a screen away. */
export function useMayLoad(ref: RefObject<HTMLElement | null>) {
  const settled = useSyncExternalStore(watch, () => done, () => false)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || settled || near) return
    const seen = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) setNear(true) }, { rootMargin: '100% 0px' })
    seen.observe(el)
    return () => seen.disconnect()
  }, [ref, settled, near])
  return settled || near
}
