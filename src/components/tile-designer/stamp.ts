import { addImageInfoToUrl } from '@/lib/tile-designer/jpegInfo'
import { VISUALISATION_TAG } from '@/lib/tile-designer/types'
import { drawMark, type Box } from './watermark'

/** The wall label's words for an exported image. With none given, the stamp still reads VISUALISATION STUDY. */
export type StampOptions = { name?: string; values?: string; code?: string; dir?: 'ltr' | 'rtl'; maxSide?: number; quality?: number }

function cssFamily(variable: string, fallback: string) {
  if (typeof document === 'undefined') return fallback
  const v = getComputedStyle(document.documentElement).getPropertyValue(variable).trim()
  return v ? `${v}, ${fallback}` : fallback
}

/**
 * Draws a canvas onto a new canvas (max long side), stamps the wall label bottom-start and the NUMU mark bottom-end
 * (await loadMark first), returns a JPEG data URL.
 * The label is the one on screen: a ground-coloured plate with square corners, the name in the display face,
 * the values, and VISUALISATION STUDY with the study code. Old calls (src) and (src, maxSide, quality) still work.
 */
export function stampCanvas(src: HTMLCanvasElement, optsOrMax?: StampOptions | number, qualityArg?: number): string {
  const opts: StampOptions = typeof optsOrMax === 'number' ? { maxSide: optsOrMax, quality: qualityArg } : (optsOrMax ?? {})
  const maxSide = opts.maxSide ?? 1600
  const quality = opts.quality ?? qualityArg ?? 0.85
  const scale = Math.min(1, maxSide / Math.max(src.width, src.height))
  const w = Math.max(1, Math.round(src.width * scale))
  const h = Math.max(1, Math.round(src.height * scale))
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  const ctx = out.getContext('2d')
  if (!ctx) return src.toDataURL('image/jpeg', quality)
  ctx.fillStyle = '#f5f1e8'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(src, 0, 0, w, h)
  const clear = drawWallLabel(ctx, w, h, opts)
  drawMark(out, { inset: clear.inset, clear, dir: opts.dir })
  return addImageInfoToUrl(out.toDataURL('image/jpeg', quality))
}

/** The wall label in canvas, sized from a 1600 px long side (inset 24, padding 20 / 24, name 36, values 20, study 15). */
export function drawWallLabel(ctx: CanvasRenderingContext2D, w: number, h: number, opts: Pick<StampOptions, 'name' | 'values' | 'code' | 'dir'>): Box & { inset: number } {
  const k = Math.max(0.5, Math.max(w, h) / 1600)
  const rtl = opts.dir === 'rtl'
  const display = cssFamily('--font-fraunces', 'Georgia, serif')
  const text = cssFamily('--font-inter', 'system-ui, sans-serif')
  const nameFont = `400 ${36 * k}px ${display}`
  const valuesFont = `500 ${20 * k}px ${text}`
  const studyFont = `600 ${15 * k}px ${text}`
  const track = 15 * k * 0.14
  const study = [{ t: `${VISUALISATION_TAG}${opts.code ? ' ' : ''}`, c: '#949494' }, { t: opts.code ?? '', c: '#ffffff' }]

  // Measure every line, so the plate fits the longest.
  ctx.font = studyFont
  const glyphs = study.flatMap(p => [...p.t].map(ch => ({ ch, c: p.c, w: ctx.measureText(ch).width })))
  const studyW = glyphs.reduce((s, g) => s + g.w, 0) + track * Math.max(0, glyphs.length - 1)
  ctx.font = nameFont
  const nameW = opts.name ? ctx.measureText(opts.name).width : 0
  ctx.font = valuesFont
  const valuesW = opts.values ? ctx.measureText(opts.values).width : 0

  const padX = 24 * k, padTop = 20 * k, padBottom = 16 * k, gap = 9 * k
  const rows: { kind: 'name' | 'values' | 'study'; lh: number }[] = []
  if (opts.name) rows.push({ kind: 'name', lh: 45 * k })
  if (opts.values) rows.push({ kind: 'values', lh: 27 * k })
  rows.push({ kind: 'study', lh: 21 * k })
  const inner = Math.min(w - 48 * k - padX * 2, Math.max(nameW, valuesW, studyW))
  const plateW = inner + padX * 2
  const plateH = padTop + padBottom + rows.reduce((s, r) => s + r.lh, 0) + gap * (rows.length - 1)
  const inset = 24 * k
  const x0 = rtl ? w - inset - plateW : inset
  const y0 = h - inset - plateH

  ctx.fillStyle = '#0e0d0c'
  ctx.beginPath()
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x0, y0, plateW, plateH, 4 * k)
  else ctx.rect(x0, y0, plateW, plateH)
  ctx.fill()

  ctx.save()
  ctx.beginPath()
  ctx.rect(x0 + padX, y0, inner, plateH)
  ctx.clip()
  ctx.textBaseline = 'alphabetic'
  let y = y0 + padTop
  const startX = rtl ? x0 + plateW - padX : x0 + padX
  for (const r of rows) {
    // Baseline about four fifths down each line box.
    const base = y + r.lh * 0.78
    if (r.kind === 'name' || r.kind === 'values') {
      ctx.font = r.kind === 'name' ? nameFont : valuesFont
      ctx.fillStyle = r.kind === 'name' ? '#ffffff' : '#b4b4b4'
      ctx.direction = rtl ? 'rtl' : 'ltr'
      ctx.textAlign = rtl ? 'right' : 'left'
      ctx.fillText((r.kind === 'name' ? opts.name : opts.values) ?? '', startX, base)
    } else {
      ctx.font = studyFont
      ctx.textAlign = 'left'
      let cx = rtl ? startX - studyW : startX
      for (const g of glyphs) {
        ctx.fillStyle = g.c
        ctx.fillText(g.ch, cx, base)
        cx += g.w + track
      }
    }
    y += r.lh + gap
  }
  ctx.restore()
  return { x: x0, y: y0, w: plateW, h: plateH, inset }
}
