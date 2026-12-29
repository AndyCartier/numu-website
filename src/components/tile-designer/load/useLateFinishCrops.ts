import { useEffect, useState } from 'react'
import type { BufferGeometry } from 'three'
import type { FinishId, SizeSpec } from '@/lib/tile-designer/types'

type Crops = Partial<Record<FinishId, string>>
const DOT_PX = 44

/** useFinishCrops (finishCrops.ts) with the renderer fetched when the pictures are first asked for. */
export function useLateFinishCrops(geometry: BufferGeometry | null, size: SizeSpec, seed: number, finishes: FinishId[], active: boolean): Crops {
  const [crops, setCrops] = useState<{ geometry: BufferGeometry | null; seed: number; urls: Crops }>({ geometry, seed, urls: {} })
  const want = finishes.join(',')
  useEffect(() => {
    if (!active || !geometry) return
    let cancelled = false
    const px = Math.round(DOT_PX * Math.min(3, Math.max(1, window.devicePixelRatio || 1)))
    const idle = () => new Promise<void>(done => { if (window.requestIdleCallback) window.requestIdleCallback(() => done()); else window.setTimeout(done, 60) })
    const draw = async () => {
      const { finishCrop } = await import('../finishCrops')
      for (const f of want.split(',') as FinishId[]) {
        await idle()
        if (cancelled) return
        const url = await finishCrop(geometry, size, f, seed, px)
        if (cancelled) return
        if (url) setCrops(c => ({ geometry, seed, urls: { ...(c.geometry === geometry && c.seed === seed ? c.urls : {}), [f]: url } }))
      }
    }
    draw().catch(() => { /* the dots keep their flat colour */ })
    return () => { cancelled = true }
  }, [active, geometry, size, seed, want])
  // Pictures of another shape or seed are never shown.
  return crops.geometry === geometry && crops.seed === seed ? crops.urls : {}
}
