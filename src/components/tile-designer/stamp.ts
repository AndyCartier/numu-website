import { addImageInfoToUrl } from '@/lib/tile-designer/jpegInfo'
import { VISUALISATION_TAG } from '@/lib/tile-designer/types'
import { drawMark, loadMark } from './watermark'

/** The wall label's words for an exported image. With none given, the stamp still reads VISUALISATION STUDY. */
export type StampOptions = { sample?: HTMLCanvasElement; name?: string; values?: string; code?: string; dir?: 'ltr' | 'rtl'; maxSide?: number; quality?: number }

function cssFamily(variable: string, fallback: string) {
  if (typeof document === 'undefined') return fallback
  const v = getComputedStyle(document.documentElement).getPropertyValue(variable).trim()
  return v ? `${v}, ${fallback}` : fallback
}

export const LABEL_PAPER = '#eeeae3'
const display = () => cssFamily('--font-fraunces', 'Georgia, serif')
const text = () => cssFamily('--font-inter', 'system-ui, sans-serif')

export async function markFonts() {
  await loadMark()
  if (typeof document === 'undefined' || !document.fonts) return
  await Promise.allSettled([
    document.fonts.load(`400 56px ${display()}`),
    document.fonts.load(`500 38px ${text()}`),
    document.fonts.load(`600 34px ${text()}`),
  ])
}

// All picture formats reserve this strip before drawing the image.
export const labelHeight = (width: number) => Math.round(width * 216 / 1080)

export function drawWallLabel(canvas: HTMLCanvasElement, opts: StampOptions) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { width, height } = canvas
  const k = width / 1080
  const rtl = opts.dir === 'rtl'
  ctx.save()
  ctx.translate(0, height - labelHeight(width))
  ctx.scale(k, k)
  ctx.fillStyle = LABEL_PAPER
  ctx.fillRect(0, 0, 1080, 217)
  ctx.textAlign = rtl ? 'right' : 'left'
  ctx.direction = 'ltr'
  ctx.textBaseline = 'alphabetic'
  const start = rtl ? 1032 : 48
  let max = 840
  const sample = opts.sample
  if (sample?.width && sample.height) {
    const scale = Math.min(180 / sample.width, 138 / sample.height)
    const w = sample.width * scale, h = sample.height * scale
    try {
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(sample, rtl ? 192 : 888 - w, (216 - h) / 2, w, h)
      max -= w + 32
    } catch { /* Keep the full label if the sample canvas is unavailable. */ }
  }
  ctx.fillStyle = '#211d19'
  ctx.font = `400 56px ${display()}`
  if (opts.name) ctx.fillText(opts.name, start, 74, max)
  ctx.fillStyle = '#48423c'
  ctx.font = `500 38px ${text()}`
  if (opts.values) ctx.fillText(opts.values, start, 126, max)
  ctx.fillStyle = '#595147'
  ctx.font = `600 34px ${text()}`
  ctx.letterSpacing = '1.3px'
  ctx.fillText([VISUALISATION_TAG, opts.code].filter(Boolean).join('   '), start, opts.name || opts.values ? 182 : 118, max)
  ctx.restore()
  drawMark(canvas, { inset: 48 * k, width: 108 * k, dir: opts.dir })
}

export function stampCanvas(src: HTMLCanvasElement, optsOrMax?: StampOptions | number, qualityArg?: number): string {
  const opts: StampOptions = typeof optsOrMax === 'number' ? { maxSide: optsOrMax, quality: qualityArg } : (optsOrMax ?? {})
  const maxSide = opts.maxSide ?? 1600
  const quality = opts.quality ?? qualityArg ?? 0.85
  const scale = Math.min(1, maxSide / Math.max(src.width, src.height + labelHeight(src.width)))
  const w = Math.max(1, Math.round(src.width * scale))
  const h = Math.max(1, Math.round(src.height * scale))
  const out = document.createElement('canvas')
  out.width = w
  out.height = Math.min(maxSide, h + labelHeight(w))
  const ctx = out.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.fillStyle = '#f5f1e8'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(src, 0, 0, w, h)
  drawWallLabel(out, opts)
  return addImageInfoToUrl(out.toDataURL('image/jpeg', quality))
}
