/**
 * Pictures for social posts, made in the browser from the designer's own renders: a crop to the post's shape
 * (4:5 portrait 1080 x 1350, 1:1 square 1080 x 1080) and one small mark, VISUALISATION STUDY with the study code
 * and numu.bio, on a ground-coloured plate at the bottom start corner. Shared by the visitor's Save images and
 * NUMU's studio page. Canvas only; nothing here sends anything anywhere.
 */
import { COPY } from '@/lib/tile-designer/copy'
import { addImageInfo } from '@/lib/tile-designer/jpegInfo'
import { VISUALISATION_TAG } from '@/lib/tile-designer/types'
import { drawMark, loadMark } from './watermark'

export type PostShape = 'portrait' | 'square'
export const POST_SIZE: Record<PostShape, [number, number]> = { portrait: [1080, 1350], square: [1080, 1080] }

function cssFamily(variable: string, fallback: string) {
  if (typeof document === 'undefined') return fallback
  const v = getComputedStyle(document.documentElement).getPropertyValue(variable).trim()
  return v ? `${v}, ${fallback}` : fallback
}

/**
 * The part of `src` with the post's shape, as large as fits, centred on `focus` (src pixels) and kept inside the
 * picture, scaled to w x h. Without a focus the middle is kept.
 */
export function cropTo(src: HTMLCanvasElement, w: number, h: number, focus?: [number, number]): HTMLCanvasElement {
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  const ctx = out.getContext('2d')
  if (!ctx || src.width < 1 || src.height < 1) return out
  const scale = Math.max(w / src.width, h / src.height)
  const cw = w / scale, ch = h / scale
  const fx = focus?.[0] ?? src.width / 2, fy = focus?.[1] ?? src.height / 2
  const sx = Math.min(src.width - cw, Math.max(0, fx - cw / 2))
  const sy = Math.min(src.height - ch, Math.max(0, fy - ch / 2))
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, sx, sy, cw, ch, 0, 0, w, h)
  return out
}

/** The mark, sized from a 1080 px wide post: inset 36, plate padding 14 / 18, text 17. Mirrors for right to left. */
export function drawShareMark(canvas: HTMLCanvasElement, opts: { code: string; dir?: 'ltr' | 'rtl' }) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const w = canvas.width, h = canvas.height
  const k = w / 1080
  const rtl = opts.dir === 'rtl'
  const text = cssFamily('--font-inter', 'system-ui, sans-serif')
  const size = 17 * k, track = size * 0.14
  const parts = [{ t: `${VISUALISATION_TAG} `, c: '#949494', f: `600 ${size}px ${text}` }, { t: opts.code, c: '#ffffff', f: `600 ${size}px ${text}` }]
  const glyphs = parts.flatMap(p => { ctx.font = p.f; return [...p.t].map(ch => ({ ch, c: p.c, f: p.f, w: ctx.measureText(ch).width })) })
  const studyW = glyphs.reduce((s, g) => s + g.w, 0) + track * Math.max(0, glyphs.length - 1)
  const siteFont = `500 ${size}px ${text}`
  ctx.font = siteFont
  const site = COPY.kit.site
  const siteW = ctx.measureText(site).width
  const padX = 18 * k, padY = 14 * k, gap = 18 * k, inset = 36 * k
  const plateW = padX * 2 + studyW + gap + siteW
  const plateH = padY * 2 + size * 1.25
  const x0 = rtl ? w - inset - plateW : inset
  const y0 = h - inset - plateH
  ctx.fillStyle = '#0e0d0c'
  ctx.beginPath()
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x0, y0, plateW, plateH, 4 * k)
  else ctx.rect(x0, y0, plateW, plateH)
  ctx.fill()
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  const base = y0 + padY + size * 0.98
  // Left to right: study line, then the site. Right to left: the same two, mirrored.
  let cx = rtl ? x0 + padX + siteW + gap : x0 + padX
  for (const g of glyphs) {
    ctx.font = g.f
    ctx.fillStyle = g.c
    ctx.fillText(g.ch, cx, base)
    cx += g.w + track
  }
  ctx.font = siteFont
  ctx.fillStyle = '#ffffff'
  ctx.fillText(site, rtl ? x0 + padX : x0 + padX + studyW + gap, base)
  drawMark(canvas, { inset, clear: { x: x0, y: y0, w: plateW, h: plateH }, dir: opts.dir })
  return canvas
}

/** Crop and mark in one step. */
export function makePost(src: HTMLCanvasElement, shape: PostShape, opts: { code: string; focus?: [number, number]; dir?: 'ltr' | 'rtl' }) {
  const [w, h] = POST_SIZE[shape]
  return drawShareMark(cropTo(src, w, h, opts.focus), opts)
}

export function toJpegBlob(canvas: HTMLCanvasElement, quality = 0.9): Promise<Blob | null> {
  return new Promise(resolve => {
    try {
      canvas.toBlob(async b => {
        try { resolve(b && new Blob([addImageInfo(new Uint8Array(await b.arrayBuffer())) as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })) } catch { resolve(b) }
      }, 'image/jpeg', quality)
    } catch { resolve(null) }
  })
}

/** Waits for the NUMU mark and the faces the study line uses; a font that fails falls back to the system face. */
export async function markFonts() {
  await loadMark()
  if (typeof document === 'undefined' || !document.fonts) return
  const text = cssFamily('--font-inter', 'system-ui, sans-serif')
  try { await Promise.all([document.fonts.load(`600 17px ${text}`), document.fonts.load(`500 17px ${text}`)]) } catch { /* draw with what is there */ }
}
