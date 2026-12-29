import { useEffect, useState } from 'react'

type Build = typeof import('@/lib/tile-designer/geometry').buildTileGeometry
let build: Build | null = null
let pending: Promise<Build> | null = null
/** buildTileGeometry, fetched with three.js after the controls. */
export function loadTileSolid() {
  pending ??= import('@/lib/tile-designer/geometry').then(m => (build = m.buildTileGeometry), e => { pending = null; throw e })
  return pending
}
if (typeof window !== 'undefined') loadTileSolid().catch(() => { /* asked for again on mount */ })

/** Null until the code is here. A failed load throws, so the designer's error boundary offers the way to reach NUMU. */
export function useTileSolid(): Build | null {
  const [ready, setReady] = useState(() => build)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    if (ready) return
    let here = true
    loadTileSolid().then(b => { if (here) setReady(() => b) }, e => { if (here) setError(() => e) })
    return () => { here = false }
  }, [ready])
  if (error) throw error
  return ready
}
