/**
 * The specimen card and the share image: the visitor's tile, its name, its values and its study line,
 * drawn as a printed card (paper ground, square corners, no rules, no shadows). Client side, canvas only.
 * The tile picture is an input, so any renderer can supply it (renderWallFlat today, a refined still later).
 */
import { COPY } from '@/lib/tile-designer/copy'
import { addImageInfoToUrl } from '@/lib/tile-designer/jpegInfo'
import { VISUALISATION_TAG } from '@/lib/tile-designer/types'
import { drawMark, loadMark } from './watermark'

export type SpecimenInput = {
  /** One tile seen straight on, cropped to the tile, ideally drawn on SPECIMEN_WELL. */
  tile: HTMLCanvasElement
  /** "Fluted", "Fluted with Cell" (specimenWords in copy.ts). */
  name: string
  /** "White · 300 × 300 mm" (specimenWords in copy.ts). */
  values: string
  /** studyCode() from share.ts. */
  code: string
  /** Identity of the full design (encodeDesign plus direction). Two designs can share a short code; the cache uses this. */
  cacheKey?: string
  dir?: 'ltr' | 'rtl'
}
export type SpecimenKind = 'card' | 'share'

/** Ground of the card, and the plate the tile sits on. Render the tile on SPECIMEN_WELL so its corners blend. */
export const SPECIMEN_PAPER = '#eeeae3'
export const SPECIMEN_WELL = '#e4ded3'
const INK = '#1a1714'
const MUTED = '#4a4642'
const FAINT = '#6b645c'

/** Card 1200 × 1500, share image 1200 × 630, in canvas pixels. */
export const SPECIMEN_SIZE: Record<SpecimenKind, [number, number]> = { card: [1200, 1500], share: [1200, 630] }

type Layout = {
  well: [number, number, number, number]
  tileMax: number
  textStart: number
  textEnd: number
  name: { size: number; base: number }
  values: { size: number; base: number }
  study: { size: number; base: number; track: number }
  site: { size: number; base: number; endAligned: boolean; text: string }
}

const LAYOUT: Record<SpecimenKind, Layout> = {
  card: {
    well: [72, 72, 1056, 1056],
    tileMax: 860,
    textStart: 72,
    textEnd: 1128,
    name: { size: 88, base: 1248 },
    values: { size: 32, base: 1312 },
    study: { size: 22, base: 1416, track: 3 },
    site: { size: 22, base: 1416, endAligned: true, text: COPY.card.site },
  },
  share: {
    well: [0, 0, 630, 630],
    tileMax: 500,
    textStart: 690,
    textEnd: 1128,
    name: { size: 84, base: 168 },
    values: { size: 28, base: 224 },
    study: { size: 18, base: 540, track: 2.5 },
    site: { size: 20, base: 576, endAligned: false, text: COPY.share.site },
  },
}

function cssFamily(variable: string, fallback: string) {
  if (typeof document === 'undefined') return fallback
  const v = getComputedStyle(document.documentElement).getPropertyValue(variable).trim()
  return v ? `${v}, ${fallback}` : fallback
}

/** Waits for the faces the card uses; a font that fails to load falls back to the system face. */
async function loadFonts(display: string, text: string) {
  if (typeof document === 'undefined' || !document.fonts) return
  try {
    await Promise.all([
      document.fonts.load(`400 88px ${display}`),
      document.fonts.load(`500 32px ${text}`),
      document.fonts.load(`600 22px ${text}`),
    ])
  } catch { /* draw with what is there */ }
}

/** Tracked text drawn letter by letter (canvas letterSpacing is not everywhere yet). Returns the width. */
function tracked(ctx: CanvasRenderingContext2D, parts: { text: string; color: string }[], x: number, y: number, track: number, alignEnd: boolean) {
  const glyphs = parts.flatMap(p => [...p.text].map(ch => ({ ch, color: p.color, w: ctx.measureText(ch).width })))
  const width = glyphs.reduce((s, g) => s + g.w, 0) + track * Math.max(0, glyphs.length - 1)
  let cx = alignEnd ? x - width : x
  ctx.textAlign = 'left'
  for (const g of glyphs) {
    ctx.fillStyle = g.color
    ctx.fillText(g.ch, cx, y)
    cx += g.w + track
  }
  return width
}

/** Largest size not above `size` at which `text` fits in `max` pixels. */
function fitSize(ctx: CanvasRenderingContext2D, text: string, font: (px: number) => string, size: number, max: number) {
  let px = size
  ctx.font = font(px)
  while (px > 24 && ctx.measureText(text).width > max) {
    px -= 2
    ctx.font = font(px)
  }
  return px
}

/** Draws the card (1200 × 1500) or the share image (1200 × 630). Mirrors for right-to-left. */
export async function drawSpecimen(input: SpecimenInput, kind: SpecimenKind): Promise<HTMLCanvasElement> {
  const [W, H] = SPECIMEN_SIZE[kind]
  const L = LAYOUT[kind]
  const rtl = input.dir === 'rtl'
  const display = cssFamily('--font-fraunces', 'Georgia, serif')
  const text = cssFamily('--font-inter', 'system-ui, sans-serif')
  await Promise.all([loadFonts(display, text), loadMark()])

  const out = document.createElement('canvas')
  out.width = W
  out.height = H
  const ctx = out.getContext('2d')
  if (!ctx) return out
  // x in the left-to-right layout, mirrored for right-to-left.
  const X = (x: number) => (rtl ? W - x : x)

  ctx.fillStyle = SPECIMEN_PAPER
  ctx.fillRect(0, 0, W, H)

  // The plate and the tile on it, centred.
  const [wx, wy, ww, wh] = L.well
  const plateX = rtl ? W - wx - ww : wx
  ctx.fillStyle = SPECIMEN_WELL
  ctx.fillRect(plateX, wy, ww, wh)
  const t = input.tile
  if (t.width > 0 && t.height > 0) {
    const s = L.tileMax / Math.max(t.width, t.height)
    const tw = Math.round(t.width * s), th = Math.round(t.height * s)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(t, Math.round(plateX + (ww - tw) / 2), Math.round(wy + (wh - th) / 2), tw, th)
  }

  ctx.textBaseline = 'alphabetic'
  ctx.direction = rtl ? 'rtl' : 'ltr'
  ctx.textAlign = rtl ? 'right' : 'left'
  const start = X(L.textStart)
  const maxW = L.textEnd - L.textStart

  // Name, in the display face, shrunk to fit its column.
  const nameFont = (px: number) => `400 ${px}px ${display}`
  fitSize(ctx, input.name, nameFont, L.name.size, maxW)
  ctx.fillStyle = INK
  ctx.fillText(input.name, start, L.name.base)

  // Values.
  const valuesFont = (px: number) => `500 ${px}px ${text}`
  // On the card the mark stands at the end of this line.
  fitSize(ctx, input.values, valuesFont, L.values.size, kind === 'card' ? maxW - 128 : maxW)
  ctx.fillStyle = MUTED
  ctx.fillText(input.values, start, L.values.base)

  // Study line: VISUALISATION STUDY in the faint ink, the code in full ink.
  ctx.font = `600 ${L.study.size}px ${text}`
  const study = [{ text: `${VISUALISATION_TAG} `, color: FAINT }, { text: input.code, color: INK }]
  tracked(ctx, study, start, L.study.base, L.study.track, rtl)

  // The site, at the end of the study line on the card, under it on the share image.
  ctx.font = `500 ${L.site.size}px ${text}`
  ctx.fillStyle = FAINT
  const siteAtEnd = L.site.endAligned !== rtl
  ctx.textAlign = siteAtEnd ? 'right' : 'left'
  ctx.fillText(L.site.text, L.site.endAligned ? X(L.textEnd) : start, L.site.base)
  drawMark(out, { inset: 0, dir: input.dir, width: 88, corner: [X(L.textEnd), kind === 'card' ? L.site.base - 42 : L.site.base] })
  return out
}

const cache = new Map<string, string>()

/** The card as a JPEG data URL, made once per design (cacheKey, else study code and direction). Holds a few at most. */
export async function getSpecimenCard(input: SpecimenInput): Promise<string> {
  const key = input.cacheKey ?? `${input.code}:${input.dir ?? 'ltr'}`
  const hit = cache.get(key)
  if (hit) return hit
  const url = addImageInfoToUrl((await drawSpecimen(input, 'card')).toDataURL('image/jpeg', 0.86))
  cache.set(key, url)
  if (cache.size > 6) cache.delete(cache.keys().next().value as string)
  return url
}
