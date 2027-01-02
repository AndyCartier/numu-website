import type { BufferGeometry } from 'three'
import { assignFinishes, cellKey, countFinishes } from '@/lib/tile-designer/arrangement'
import { specimenFinishes } from '@/lib/tile-designer/copy'
import { layoutWall } from '@/lib/tile-designer/layout'
import { tileBounds } from '@/lib/tile-designer/outline'
import type { SizeSpec, WallSpec } from '@/lib/tile-designer/types'
import { renderWallFlat } from './load/LateCloseUp'
import { LABEL_PAPER } from './stamp'

export async function finishSample({ geometry, size, wall, seed }: {
  geometry: BufferGeometry; size: SizeSpec; wall: WallSpec; seed: number
}) {
  try {
    const tones = specimenFinishes(wall)
    if (tones.length < 2) return
    const drift = wall.arrangement === 'drift'
    const hex = size.outline === 'hexagon'
    const { widthMm: w, heightMm: h } = tileBounds(size)
    const gap = wall.jointMm
    // A drift reads as four tiles in a row. Wide tiles are stacked instead: in a row they would be a thin strip.
    const stacked = drift && !hex && w > h * 1.4
    const width = w + (stacked ? 0 : drift ? 3 : 1) * (size.widthMm + gap) * (hex ? Math.sqrt(3) / 2 : 1)
    const height = h + ((stacked ? 3 : drift ? 0 : 1) + (hex ? 0.5 : 0)) * (h + gap)
    const layout = layoutWall(size, width, height, gap)
    const finishes = assignFinishes(drift ? { ...wall, driftDirection: 'horizontal' } : wall, layout)
    const keys = layout.cells.map(c => cellKey(c.col, c.row))

    // A small share can round to zero, or a hand-set tile can fall outside this layout.
    for (const tone of tones) {
      const counts = countFinishes(finishes)
      if (counts[tone]) continue
      const donor = tones.reduce((a, b) => counts[a] >= counts[b] ? a : b)
      const key = keys.find(k => finishes[k] === donor)
      if (key) finishes[key] = tone
    }
    if (drift) {
      const ordered = Object.values(finishes).sort((a, b) => tones.indexOf(a) - tones.indexOf(b))
      keys.forEach((key, i) => { finishes[key] = ordered[stacked ? ordered.length - 1 - i : i] })
    }

    const scale = 480 / Math.max(width, height)
    return await renderWallFlat({ geometry, layout, finishes, seed, noShadow: hex, pxW: width * scale, pxH: height * scale, background: LABEL_PAPER })
  } catch {
    // The main picture and caption can still be saved without the sample.
    return undefined
  }
}
