'use client'

/**
 * The Finish step's swatch pictures: one tile per finish, rendered straight on by the shared flat renderer (the
 * same material and light as the plain wall), cropped to a square from the middle of its face. A dot then shows
 * the tone as the renderer draws it, stain, patches and all, not a flat colour that only names it.
 *
 * Renders only while asked for, one finish per idle moment, so a tap never waits on it. Results are kept per
 * geometry (it already carries the size), finish, seed and pixel size; a new shape or size starts afresh.
 */
import { useEffect, useState } from 'react'
import type * as T from 'three'
import type { FinishId, SizeSpec } from '@/lib/tile-designer/types'
import { tileOutline } from '@/lib/tile-designer/outline'
import { layoutOne } from '@/lib/tile-designer/layout'
import { renderWallFlat } from './TileCloseUp'
import { CLOSE_UP_LIGHT } from './tileField'

/** The dot's size in CSS pixels (.td-swatch-dot). */
const DOT_PX = 44
/** Share of the tile's short side the crop takes: the middle of the face, clear of its edges. */
const CROP = 0.62

const cache = new WeakMap<T.BufferGeometry, Map<string, Promise<string | null>>>()

/** A data URL of the middle of one tile in this finish, or null when it cannot be drawn (no WebGL). */
export function finishCrop(geometry: T.BufferGeometry, size: SizeSpec, finish: FinishId, seed: number, px: number): Promise<string | null> {
  let byKey = cache.get(geometry)
  if (!byKey) { byKey = new Map(); cache.set(geometry, byKey) }
  const key = `${finish}|${seed}|${px}`
  let p = byKey.get(key)
  if (!p) {
    p = (async () => {
      const pts = tileOutline(size)
      const tw = Math.max(...pts.map(q => q[0])) - Math.min(...pts.map(q => q[0]))
      const th = Math.max(...pts.map(q => q[1])) - Math.min(...pts.map(q => q[1]))
      const one = layoutOne(tw, th)
      const fin = Object.fromEntries(one.cells.map(c => [`${c.col},${c.row}`, finish])) as Record<string, FinishId>
      // Render the tile so that the crop comes out at px.
      const perMm = px / (CROP * Math.min(tw, th))
      const tile = await renderWallFlat({
        geometry, layout: one, finishes: fin,
        light: { ...CLOSE_UP_LIGHT, elevationDeg: 28 }, seed, pxW: Math.round(tw * perMm), pxH: Math.round(th * perMm),
      })
      const out = document.createElement('canvas')
      out.width = out.height = px
      const g = out.getContext('2d')
      if (!g) return null
      const side = Math.min(tile.width, tile.height) * CROP
      g.drawImage(tile, (tile.width - side) / 2, (tile.height - side) / 2, side, side, 0, 0, px, px)
      return out.toDataURL('image/jpeg', 0.9)
    })().catch(() => null)
    byKey.set(key, p)
  }
  return p
}

/**
 * The swatch pictures for these finishes while `active` (the Finish step is open). Finishes not drawn yet are
 * missing from the result, and the dot keeps its flat colour until they arrive.
 */
export function useFinishCrops(geometry: T.BufferGeometry, size: SizeSpec, seed: number, finishes: FinishId[], active: boolean) {
  const [crops, setCrops] = useState<{ geometry: T.BufferGeometry; seed: number; urls: Partial<Record<FinishId, string>> }>({ geometry, seed, urls: {} })
  const want = finishes.join(',')
  useEffect(() => {
    if (!active) return
    let cancelled = false
    let idle = 0
    const px = Math.round(DOT_PX * Math.min(3, Math.max(1, window.devicePixelRatio || 1)))
    const ric = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 60))
    const cic = window.cancelIdleCallback ?? window.clearTimeout
    const queue = want.split(',') as FinishId[]
    const next = () => {
      const f = queue.shift()
      if (!f || cancelled) return
      finishCrop(geometry, size, f, seed, px).then(url => {
        if (cancelled) return
        if (url) setCrops(c => (c.geometry === geometry && c.seed === seed ? { ...c, urls: { ...c.urls, [f]: url } } : { geometry, seed, urls: { [f]: url } }))
        idle = ric(next) as number
      })
    }
    idle = ric(next) as number
    return () => { cancelled = true; cic(idle) }
  }, [active, geometry, size, seed, want])
  // Pictures of another shape or seed are never shown.
  return crops.geometry === geometry && crops.seed === seed ? crops.urls : {}
}
