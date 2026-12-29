import { useSyncExternalStore } from 'react'

const QUERY = '(prefers-reduced-motion: reduce)'
const subscribe = (cb: () => void) => { const m = matchMedia(QUERY); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb) }
const read = () => !matchMedia(QUERY).matches && !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData

/** False on the server, with reduced motion and with data saving on: the still picture stays. */
export const useMotionAllowed = () => useSyncExternalStore(subscribe, read, () => false)
