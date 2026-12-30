'use client'

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type * as T from 'three'
import type { FinishId, WallLayout } from '@/lib/tile-designer/types'
import { VISUALISATION_TAG } from '@/lib/tile-designer/types'
import { renderWallFlat } from './TileCloseUp'
import { CLOSE_UP_LIGHT } from './tileField'

/**
 * A straight-on view of a plain wall covered in the tiles, so arrangements (checker, scatter, drift)
 * can be seen without a room photo. Renders off screen with the shared flat renderer, a beat after
 * the last change, and draws the result into a 2D canvas.
 */
export type FlatWallHandle = {
  /** The wall point under a screen point, in mm from the wall's bottom-left corner, or null off the wall. */
  wallPointAt(clientX: number, clientY: number): [number, number] | null
}

const FlatWall = forwardRef<FlatWallHandle, {
  geometry: T.BufferGeometry; layout: WallLayout; finishes: Record<string, FinishId>; stages?: Record<string, number>; seed: number; className?: string
  /** How far the resting view is zoomed in: the wall is drawn that much finer. */
  detail?: number
}>(function FlatWall({ geometry, layout, finishes, stages, seed, className, detail = 1 }, ref) {
  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const layoutRef = useRef(layout)
  layoutRef.current = layout
  // The canvas shows the whole wall straight on, so the mapping is a plain scale.
  useImperativeHandle(ref, () => ({
    wallPointAt(clientX: number, clientY: number) {
      const c = canvasRef.current
      if (!c || !c.style.width) return null
      const r = c.getBoundingClientRect()
      const fx = (clientX - r.left) / r.width, fy = (clientY - r.top) / r.height
      if (!(fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1)) return null
      return [fx * layoutRef.current.wallWidthMm, (1 - fy) * layoutRef.current.wallHeightMm]
    },
  }), [])
  const [box, setBox] = useState<[number, number]>([0, 0])
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setBox([e.contentRect.width, e.contentRect.height]))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const [bw, bh] = box
    if (bw < 2 || bh < 2) return
    let cancelled = false
    const timer = window.setTimeout(async () => {
      const dpr = Math.min(2, (window.devicePixelRatio || 1) * detail)
      const aspect = layout.wallWidthMm / layout.wallHeightMm
      const w = Math.min(bw, bh * aspect), h = w / aspect
      try {
        const out = await renderWallFlat({ geometry, layout, finishes, stages, light: { ...CLOSE_UP_LIGHT, elevationDeg: 28 }, seed, pxW: w * dpr, pxH: h * dpr })
        const c = canvasRef.current
        if (cancelled || !c) return
        c.width = out.width
        c.height = out.height
        c.style.width = `${w}px`
        c.style.height = `${h}px`
        c.getContext('2d')?.drawImage(out, 0, 0)
        setFailed(false)
      } catch {
        if (!cancelled) setFailed(true)
      }
    }, 120)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [box, geometry, layout, finishes, stages, seed, detail])

  return (
    <div ref={boxRef} className={className} style={{ display: 'grid', placeItems: 'center' }} data-failed={failed ? '1' : undefined}
      role="img" aria-label="Your tiles across a plain wall. Visualisation study.">
      <canvas ref={canvasRef} />
      <span className="td-tag">{VISUALISATION_TAG}</span>
    </div>
  )
})

export default FlatWall
