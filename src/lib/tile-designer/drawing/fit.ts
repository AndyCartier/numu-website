import { outlineSignedDistance } from '../outline'
import type { Drawing, SizeSpec } from '../types'
import { sanitizeDrawing } from './share'

// Keep the centre fixed, including for a single mark away from the centre.
export function fitDrawing(drawing: Drawing, size: SizeSpec): Drawing {
  if (!drawing.strokes.length) return drawing
  const distance = outlineSignedDistance(size)
  let lo = 0, hi = 1
  const fits = (scale: number) => drawing.strokes.every(({ pts, widthMm }) =>
    pts.every(([x, y]) => distance(x * scale, y * scale) + Math.max(30, widthMm * scale) / 2 + 2 <= 0))
  while (fits(hi)) hi *= 2
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2
    if (fits(mid)) lo = mid
    else hi = mid
  }
  const fitted = { ...drawing, strokes: drawing.strokes.map(stroke => ({
    ...stroke,
    widthMm: Math.max(30, Math.min(120, Math.round(stroke.widthMm * lo))),
    pts: stroke.pts.map(([x, y]): [number, number] => [Math.round(x * lo / 2) * 2, Math.round(y * lo / 2) * 2]),
  })) }
  // An enlargement can need more bytes for point offsets.
  return sanitizeDrawing(fitted, size) ?? drawing
}

export function drawingAtSize(drawing: Drawing, size: SizeSpec): Drawing {
  return sanitizeDrawing(drawing, size) ? drawing : fitDrawing(drawing, size)
}
