import { NUMU_MARK } from '@/lib/tile-designer/numuMark'

/**
 * The NUMU mark on every picture that leaves the page: the solid wordmark, small and half transparent, at the
 * bottom end corner (opposite the study label). Ink on a light picture, cream on a dark one.
 */
export const MARK_OPACITY = 0.55
const INK = '#1a1714', CREAM = '#f7f2e8'
const RATIO = NUMU_MARK.height / NUMU_MARK.width

let mark: HTMLImageElement | null = null
let ready: Promise<void> | null = null
/** Decodes the wordmark once. Await it before drawing; it is built into the page, so it cannot fail to download. */
export function loadMark(): Promise<void> {
  if (typeof Image === 'undefined') return Promise.resolve()
  return ready ??= new Promise(resolve => {
    const img = new Image()
    img.onload = () => { mark = img; resolve() }
    img.onerror = () => resolve()
    img.src = NUMU_MARK.src
  })
}

/** Whether ink or cream reads better, from the mean brightness (0 to 255) under the mark. */
export const markColour = (brightness: number) => (brightness > 140 ? INK : CREAM)

function brightness(src: CanvasImageSource, x: number, y: number, w: number, h: number): number {
  const probe = document.createElement('canvas')
  probe.width = 8
  probe.height = 8
  const ctx = probe.getContext('2d', { willReadFrequently: true })
  if (!ctx) return 255
  try {
    ctx.imageSmoothingQuality = 'medium'
    ctx.drawImage(src, x, y, w, h, 0, 0, 8, 8)
    const d = ctx.getImageData(0, 0, 8, 8).data
    let sum = 0
    for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
    return sum / 64
  } catch { return 255 }
}

export type Box = { x: number; y: number; w: number; h: number }
type MarkOptions = {
  /** Distance from the edges, in canvas pixels. */
  inset: number
  dir?: 'ltr' | 'rtl'
  /** The study label already on the picture: the mark goes above it when the two would touch. */
  clear?: Box
  /** Where the mark's outer bottom corner goes, instead of the corner of the canvas. */
  corner?: [number, number]
  width?: number
}

export function drawMark(canvas: HTMLCanvasElement, opts: MarkOptions) {
  const ctx = canvas.getContext('2d')
  if (!ctx || !mark) return
  const rtl = opts.dir === 'rtl'
  const w = Math.round(opts.width ?? Math.min(canvas.width * 0.085, canvas.height * 0.11 / RATIO))
  const h = Math.round(w * RATIO)
  const [cx, cy] = opts.corner ?? [rtl ? opts.inset : canvas.width - opts.inset, canvas.height - opts.inset]
  const x = Math.round(rtl ? cx : cx - w)
  let y = Math.round(cy - h)
  const c = opts.clear, gap = opts.inset / 2
  if (c && x < c.x + c.w + gap && x + w > c.x - gap && y + h > c.y - gap) y = Math.round(c.y - gap - h)
  const tint = document.createElement('canvas')
  tint.width = w
  tint.height = h
  const t = tint.getContext('2d')
  if (!t) return
  t.imageSmoothingQuality = 'high'
  t.drawImage(mark, 0, 0, w, h)
  t.globalCompositeOperation = 'source-in'
  t.fillStyle = markColour(brightness(canvas, x, y, w, h))
  t.fillRect(0, 0, w, h)
  ctx.save()
  ctx.globalAlpha = MARK_OPACITY
  ctx.drawImage(tint, x, y)
  ctx.restore()
}
/** Mean brightness of part of a picture on this site, for the mark on screen. */
export const pictureBrightness = brightness
