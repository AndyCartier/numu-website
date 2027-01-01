import { buildHeightfield } from '@/lib/tile-designer/heightfield'
import { buildTileGeometry, tileBounds } from '@/lib/tile-designer/geometry'
import { FINISH_ORDER, representativeFinish } from '@/lib/tile-designer/arrangement'
import type { FinishId, TileDesign } from '@/lib/tile-designer/types'
import { finishSample } from '../finishSample'
import { renderCloseUp } from '../TileCloseUp'
import { markFonts, stampCanvas } from '../stamp'
import { specimenWords } from '@/lib/tile-designer/copy'
import { studyCode } from '@/lib/tile-designer/share'
import { drawMark } from '../watermark'

export async function renderProducts(design: TileDesign, signal: AbortSignal) {
  const { size, shape, wall } = design
  await markFonts()
  signal.throwIfAborted()
  const field = buildHeightfield(shape, size)
  const geometry = buildTileGeometry(field, size)
  const { widthMm, heightMm } = tileBounds(size)
  const chosen = representativeFinish(wall)
  const samples = {} as Record<FinishId, string>

  async function picture(finish: FinishId, pixels: number, view: 'cover' | 'sample' | 'detail') {
    signal.throwIfAborted()
    const detail = view === 'detail'
    const canvas = await renderCloseUp({
      geometry, size, seed: shape.seed, finish, pxW: pixels, pxH: pixels, paper: !detail,
      pose: {
        pitch: detail ? -0.75 : -0.39, yaw: detail ? 0.22 : -0.12, roll: detail ? -0.18 : 0.04,
        zoom: detail ? 1.65 * Math.max(widthMm, heightMm) / Math.min(widthMm, heightMm) : 0.68,
        focusX: 0, focusY: detail ? -0.5 + 0.24 * Math.min(1, widthMm / heightMm) : 0, azimuthDeg: 155, elevationDeg: detail ? 23 : 37,
      },
    })
    if (view === 'cover') return stampCanvas(canvas, {
      sample: await finishSample({ geometry, size, wall, seed: shape.seed }),
      ...specimenWords(design), code: studyCode(design), maxSide: 2400, quality: 0.95,
    })
    drawMark(canvas, { inset: pixels * 0.025, width: pixels * (pixels < 1000 ? 0.11 : 0.085) })
    return canvas.toDataURL('image/jpeg', 0.95)
  }

  try {
    const cover = await picture(chosen, 1800, 'cover')
    for (const id of FINISH_ORDER) samples[id] = await picture(id, 800, 'sample')
    const detail = await picture(chosen, 1800, 'detail')
    const depth = field.data.reduce((max, h) => Math.max(max, h), 0)
    return { cover, samples, detail, depth, field }
  } finally {
    geometry.dispose()
  }
}
