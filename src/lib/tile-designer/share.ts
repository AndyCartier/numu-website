import { viewQuery, type LinkView } from './linkView'
import { grids, shapes, changes, layers, ranges, type Recipe, type Slider } from './builder'
import { packDrawing, sanitizeDrawing, unpackDrawing } from './drawing/share'
import { clampBorderMm, clampJointMm, MOULD } from './limits'
import { handMap, PLAIN_WALL_MM } from './layout'
import { isNewFamily, NEW_FAMILY_IDS } from './patterns/ids'
import type { ArrangementMode, FamilyId, FinishId, OutlineId, SizeSpec, TileDesign } from './types'

/**
 * Share links for a tile design. A design is packed into a short positional JSON array,
 * then base64url encoded. Decoding validates everything: anything unknown is rejected
 * (ids, wrong types) or clamped (numbers). Nothing here throws.
 *
 * Version 5 adds pattern ids and stores the relief version separately.
 * Version 4 selects continuous relief controls. Earlier links retain their original profiles.
 * Version 3 appends the frame width and extends the family and joint ranges. Version 2 keys hand-set tiles from the middle of the wall ("dc,dr", layout.ts handMap). 1 keyed them by
 * "col,row" of whatever wall was on screen; those keys are read as tiles of the plain wall, which is where an
 * old link showed them as made, and converted, so an old link still opens with its tiles near where they were.
 */

const OLD_FAMILIES: FamilyId[] = ['pillow', 'fluted', 'terrace', 'cell', 'coffer', 'arc']
const FAMILIES: FamilyId[] = [...OLD_FAMILIES, 'voronoi', 'quarter']
const ALL_FAMILIES: FamilyId[] = [...FAMILIES, ...NEW_FAMILY_IDS]
const DRAW_FAMILIES: FamilyId[] = [...ALL_FAMILIES, 'drawn']
const BUILD_FAMILIES: FamilyId[] = [...ALL_FAMILIES, 'custom']
// A single flag byte outside the drawing range preserves an absent optional field.
const NO_DRAWING = 'CA'
const OUTLINES: OutlineId[] = ['square', 'rectangle', 'hexagon']
const FINISHES: FinishId[] = ['ivory', 'rust', 'dark']
const ARRANGEMENTS: ArrangementMode[] = ['single', 'checker', 'scatter', 'drift']
const BLEND_MODES: Array<'fade' | 'layer'> = ['fade', 'layer']
const DRIFTS: Array<'horizontal' | 'vertical' | 'diagonal'> = ['horizontal', 'vertical', 'diagonal']

export const MAX_OVERRIDES = 400
const MAX_CONTROL_KEYS = 12
const MAX_ENCODED_LENGTH = 16_000
const MAX_CELL_INDEX = 999
const MAX_SEED = 2_147_483_647
const BLOCKED_KEYS = new Set(['__proto__', 'prototype', 'constructor'])
const CONTROL_KEY = /^[A-Za-z][A-Za-z0-9]{0,23}$/

/** Option lists shared by the brief form and the API route. */
export const BRIEF_OPTIONS = {
  projectType: ['Hospitality', 'Residential', 'Workplace', 'Retail', 'Cultural', 'Other'],
  wallSize: ['Under 5 m²', '5 to 15 m²', '15 to 40 m²', 'Over 40 m²', 'Not sure yet'],
  timing: ['Exploring', 'Within 3 months', 'Within 6 months', 'Later'],
} as const

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const r3 = (n: number) => Math.round(n * 1000) / 1000
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const unit = (v: unknown): number | null => { const n = num(v); return n === null ? null : r3(Math.min(1, Math.max(0, n))) }
/** Scatter mix weights run 0 to 10 (the default is 6 / 3 / 1); only their ratio matters. */
const weight = (v: unknown): number | null => { const n = num(v); return n === null ? null : r3(Math.min(10, Math.max(0, n))) }
const idx = <T,>(list: readonly T[], v: unknown): T | null => (typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as unknown as T) : null)

function int(v: unknown, min: number, max: number): number | null {
  const n = num(v)
  if (n === null) return null
  return Math.min(max, Math.max(min, Math.round(n)))
}

function sanitizeRecipe(raw: unknown): Recipe | null {
  if (!isRecord(raw) || !Array.isArray(raw.change) || raw.change.length > 2) return null
  const grid = idx(grids, raw.grid), shape = idx(shapes, raw.shape), second = idx(layers, raw.second)
  if (!grid || !shape || !second) return null
  const change: Recipe['change'] = []
  for (const key of raw.change) {
    const item = idx(changes, key)
    if (!item || change.includes(item)) return null
    change.push(item)
  }
  const values = {} as Record<Slider, number>
  for (const key of Object.keys(ranges) as Slider[]) {
    const n = num(raw[key])
    const [min, max] = ranges[key]
    if (n === null || !Number.isInteger(n) || n < min || n > max) return null
    values[key] = n
  }
  return { grid, shape, second, change, ...values }
}

function packRecipe(r: Recipe) {
  return [grids.indexOf(r.grid), shapes.indexOf(r.shape), layers.indexOf(r.second),
    r.spacing, r.turn, r.size, r.height, r.amount, ...r.change.map(c => changes.indexOf(c))]
}

function unpackRecipe(a: unknown) {
  if (!Array.isArray(a) || a.length < 8 || a.length > 10 || !a.every(Number.isInteger)) return null
  return { grid: grids[a[0]], shape: shapes[a[1]], second: layers[a[2]], spacing: a[3],
    turn: a[4], size: a[5], height: a[6], amount: a[7], change: a.slice(8).map(i => changes[i]) }
}

function snapSize(v: unknown): number | null {
  const n = num(v)
  if (n === null) return null
  return Math.min(600, Math.max(200, Math.round(n / 50) * 50))
}

/**
 * Validate and clean any value into a TileDesign. Returns null if the structure is wrong
 * or an id is unknown. Numbers are clamped into range, rounded, and snapped where needed.
 */
export function sanitizeDesign(raw: unknown): TileDesign | null {
  try {
    if (!isRecord(raw) || (raw.v !== 1 && raw.v !== 2 && raw.v !== 3)) return null
    const legacy = raw.v === 1
    const { shape, size, wall } = raw
    if (!isRecord(shape) || !isRecord(size) || !isRecord(wall)) return null

    const drawn = raw.v === 3 && shape.primary === 'drawn'
    const custom = raw.v === 3 && shape.primary === 'custom'
    if (shape.secondary === 'custom' || (custom ? shape.secondary !== null : shape.recipe !== undefined)) return null
    const recipe = custom ? sanitizeRecipe(shape.recipe) : undefined
    if (recipe === null) return null
    if (shape.secondary === 'drawn' || (!drawn && shape.drawing !== undefined)) return null
    const families = custom ? BUILD_FAMILIES : drawn ? DRAW_FAMILIES : raw.v === 3 ? ALL_FAMILIES : OLD_FAMILIES
    const border = raw.v === 3 ? num((custom || drawn) && shape.borderMm === undefined ? 0 : shape.borderMm) : MOULD.borderMm
    if (border === null) return null
    const borderMm = r3(clampBorderMm(border))
    const primary = idx(families, shape.primary)
    const secondary = shape.secondary === null ? null : idx(families, shape.secondary)
    const blendMode = idx(BLEND_MODES, shape.blendMode)
    const blend = unit(shape.blend), depth = unit(shape.depth), softness = unit(shape.softness)
    const seed = int(shape.seed, 0, MAX_SEED)
    if (!primary || (shape.secondary !== null && !secondary) || !blendMode || blend === null || depth === null || softness === null || seed === null) return null
    if (!isRecord(shape.controls)) return null

    const controls: TileDesign['shape']['controls'] = {}
    for (const fam of Object.keys(shape.controls)) {
      const family = idx(families, fam)
      if (!family) return null
      const values = shape.controls[fam]
      if (!isRecord(values)) return null
      const clean: Record<string, number> = {}
      const keys = Object.keys(values)
      if (keys.length > MAX_CONTROL_KEYS || ((family === 'custom' || family === 'drawn') && keys.length)) return null
      for (const key of keys) {
        if (BLOCKED_KEYS.has(key) || !CONTROL_KEY.test(key)) return null
        const value = unit(values[key])
        if (value === null) return null
        clean[key] = value
      }
      controls[family] = clean
    }

    const outline = idx(OUTLINES, size.outline)
    const widthMm = snapSize(size.widthMm), heightMm = snapSize(size.heightMm)
    if (!outline || widthMm === null || heightMm === null) return null

    const drawing = shape.drawing === undefined ? undefined : sanitizeDrawing(shape.drawing, { outline, widthMm, heightMm })
    if (drawing === null) return null

    const arrangement = idx(ARRANGEMENTS, wall.arrangement)
    const finish = idx(FINISHES, wall.finish)
    const driftDirection = idx(DRIFTS, wall.driftDirection)
    if (!arrangement || !finish || !driftDirection) return null
    if (!Array.isArray(wall.checker) || wall.checker.length !== 2) return null
    const c0 = idx(FINISHES, wall.checker[0]), c1 = idx(FINISHES, wall.checker[1])
    if (!c0 || !c1) return null
    if (!isRecord(wall.mix)) return null
    const mw = weight(wall.mix.ivory), mo = weight(wall.mix.rust), mb = weight(wall.mix.dark)
    if (mw === null || mo === null || mb === null) return null
    const shuffleSeed = int(wall.shuffleSeed, 0, MAX_SEED)
    const jointRaw = num(wall.jointMm)
    if (shuffleSeed === null || jointRaw === null) return null
    const jointMm = r3(raw.v === 3 ? clampJointMm(jointRaw) : Math.min(10, Math.max(0, jointRaw)))
    if (!isRecord(wall.overrides)) return null

    const overrides: Record<string, FinishId> = {}
    const okeys = Object.keys(wall.overrides)
    if (okeys.length > MAX_OVERRIDES) return null
    for (const key of okeys) {
      if (BLOCKED_KEYS.has(key)) return null
      const m = /^(-?\d{1,3}),(-?\d{1,3})$/.exec(key)
      if (!m) return null
      if (Math.abs(Number(m[1])) > MAX_CELL_INDEX || Math.abs(Number(m[2])) > MAX_CELL_INDEX) return null
      const f = idx(FINISHES, wall.overrides[key])
      if (!f) return null
      overrides[`${Number(m[1])},${Number(m[2])}`] = f
    }
    const hand = legacy ? fromPlainWall(overrides, { outline, widthMm, heightMm }, jointMm) : overrides

    return {
      v: 3,
      shape: { ...(recipe ? { recipe } : {}), ...(drawing ? { drawing } : {}), ...(raw.v === 3 && (shape.reliefVersion === 4 || shape.reliefVersion === 5) ? { reliefVersion: shape.reliefVersion } : {}), borderMm, primary, secondary, blend, blendMode, controls, depth, softness, seed },
      size: { outline, widthMm, heightMm },
      wall: { arrangement, finish, checker: [c0, c1], mix: { ivory: mw, rust: mo, dark: mb }, driftDirection, shuffleSeed, jointMm, overrides: hand },
    }
  } catch {
    return null
  }
}

/** Version 1 hand-set keys ("col,row" of the wall shown) to hand keys, reading them as tiles of the plain wall. */
function fromPlainWall(abs: Record<string, FinishId>, size: SizeSpec, jointMm: number): Record<string, FinishId> {
  const keys = Object.keys(abs)
  if (!keys.length) return {}
  // Recover the original anchor before centring whole tiles. Only the two
  // columns bracketing the old centre can contain its nearest neighbour.
  const [W, H] = PLAIN_WALL_MM
  const hex = size.outline === 'hexagon'
  const dx = (size.widthMm + jointMm) * (hex ? Math.sqrt(3) / 2 : 1)
  const dy = (size.outline === 'rectangle' ? size.heightMm : size.widthMm) + jointMm
  const x0 = hex ? 0 : size.widthMm / 2
  const first = Math.floor((W / 2 - x0) / dx)
  const cells = []
  for (const col of [first, first + 1]) {
    const y0 = hex ? (col % 2) * dy / 2 : (dy - jointMm) / 2
    const row = Math.ceil((H / 2 - y0) / dy - 0.5)
    cells.push({ col, row, x: x0 + col * dx, y: y0 + row * dy })
  }
  const map = handMap({ wallWidthMm: W, wallHeightMm: H, cols: 2, rows: 1, cells, raised: hex ? 1 : undefined })
  if (!map) return {}
  const out: Record<string, FinishId> = {}
  for (const key of keys) {
    const [col, row] = key.split(',').map(Number)
    const k = map.handKey(col, row)
    const [dc, dr] = k.split(',').map(Number)
    if (Math.abs(dc) <= MAX_CELL_INDEX && Math.abs(dr) <= MAX_CELL_INDEX) out[k] = abs[key]
  }
  return out
}

function toBase64Url(text: string): string {
  const b64 = typeof Buffer !== 'undefined' ? Buffer.from(text, 'utf8').toString('base64') : btoa(text)
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(s: string): string | null {
  if (!s || s.length > MAX_ENCODED_LENGTH || !/^[A-Za-z0-9_-]+$/.test(s)) return null
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/')
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
  try {
    return typeof Buffer !== 'undefined' ? Buffer.from(padded, 'base64').toString('utf8') : atob(padded)
  } catch {
    return null
  }
}

function hasNewFamily(shape: TileDesign['shape']) {
  return isNewFamily(shape.primary) || (shape.secondary !== null && isNewFamily(shape.secondary))
    || Object.keys(shape.controls).some(isNewFamily)
}

/**
 * Compact positional layout (all values rounded to 3 decimals):
 * [version, primary, secondary(-1 none), blend, blendMode, depth, softness, seed,
 *  outline, width/50, height/50, arrangement, finish, checkerA, checkerB, mixW, mixO, mixB,
 *  drift, shuffleSeed, joint, controls, overrides, borderMm, reliefVersion (version 5)]
 * controls = [[family, [key, value, key, value ...]] ...]; overrides = flat [dc, dr, finish ...] (hand keys).
 * The original 24-slot version 6 is the short form for relief version 5.
 * Drawings use 26 slots with an explicit relief version and the stroke data.
 * Version 7 uses the last slot for a pattern recipe.
 * Versions 1 and 2 omit borderMm. Version 1 uses absolute overrides [col, row, finish ...].
 */
export function encodeDesign(d: TileDesign): string {
  const c = sanitizeDesign(d)
  if (!c) return ''
  const { shape, size, wall } = c
  const custom = shape.primary === 'custom'
  const drawn = shape.primary === 'drawn'
  const extended = custom || drawn || hasNewFamily(shape)
  const families = custom ? BUILD_FAMILIES : drawn ? DRAW_FAMILIES : extended ? ALL_FAMILIES : FAMILIES
  const controls = families.filter(f => shape.controls[f]).map(f => {
    const flat: Array<string | number> = []
    for (const [k, v] of Object.entries(shape.controls[f]!)) flat.push(k, v)
    return [families.indexOf(f), flat]
  })
  const overrides: number[] = []
  for (const [key, f] of Object.entries(wall.overrides)) {
    const [dc, dr] = key.split(',').map(Number)
    overrides.push(dc, dr, FINISHES.indexOf(f))
  }
  const packed: unknown[] = [
    custom ? 7 : drawn ? 6 : extended ? 5 : shape.reliefVersion === 5 ? 6 : shape.reliefVersion ?? 3, families.indexOf(shape.primary), shape.secondary ? families.indexOf(shape.secondary) : -1, shape.blend, BLEND_MODES.indexOf(shape.blendMode),
    shape.depth, shape.softness, shape.seed,
    OUTLINES.indexOf(size.outline), size.widthMm / 50, size.heightMm / 50,
    ARRANGEMENTS.indexOf(wall.arrangement), FINISHES.indexOf(wall.finish), FINISHES.indexOf(wall.checker[0]), FINISHES.indexOf(wall.checker[1]),
    wall.mix.ivory, wall.mix.rust, wall.mix.dark, DRIFTS.indexOf(wall.driftDirection), wall.shuffleSeed, wall.jointMm,
    controls, overrides, shape.borderMm,
  ]
  if (extended) packed.push(shape.reliefVersion ?? 3)
  if (custom && shape.recipe) packed.push(packRecipe(shape.recipe))
  if (drawn) packed.push(shape.drawing ? packDrawing(shape.drawing, size) : NO_DRAWING)
  return toBase64Url(JSON.stringify(packed))
}

const pick = <T,>(list: readonly T[], i: unknown): T | undefined => (typeof i === 'number' && Number.isInteger(i) ? list[i] : undefined)

export function decodeDesign(s: string): TileDesign | null {
  try {
    if (typeof s !== 'string') return null
    const text = fromBase64Url(s)
    if (!text) return null
    const a: unknown = JSON.parse(text)
    if (!Array.isArray(a) || ![1, 2, 3, 4, 5, 6, 7].includes(a[0])) return null
    const custom = a[0] === 7
    const drawn = a[0] === 6 && a.length === 26
    const extended = custom || drawn || a[0] === 5
    if (a.length !== (custom || drawn ? 26 : extended ? 25 : a[0] >= 3 ? 24 : 23)) return null
    if (extended && ((a[24] !== 3 && a[24] !== 4 && a[24] !== 5) || toBase64Url(text) !== s)) return null
    const families = custom ? BUILD_FAMILIES : drawn ? DRAW_FAMILIES : extended ? ALL_FAMILIES : a[0] >= 3 ? FAMILIES : OLD_FAMILIES

    if (custom && pick(families, a[1]) !== 'custom') return null
    const recipe = custom ? unpackRecipe(a[25]) : undefined
    if (drawn && pick(families, a[1]) !== 'drawn') return null
    const drawing = drawn && a[25] !== NO_DRAWING ? unpackDrawing(a[25]) : undefined
    const controls: Record<string, Record<string, unknown>> = {}
    if (!Array.isArray(a[21]) || a[21].length > families.length) return null
    for (const entry of a[21]) {
      if (!Array.isArray(entry) || entry.length !== 2 || !Array.isArray(entry[1]) || entry[1].length % 2 !== 0) return null
      const fam = pick(families, entry[0])
      if (!fam || (extended && Object.hasOwn(controls, fam))) return null
      const values: Record<string, unknown> = {}
      for (let i = 0; i < entry[1].length; i += 2) {
        const key = entry[1][i]
        if (typeof key !== 'string' || BLOCKED_KEYS.has(key) || (extended && Object.hasOwn(values, key))) return null
        values[key] = entry[1][i + 1]
      }
      controls[fam] = values
    }

    const overrides: Record<string, unknown> = {}
    const flat = a[22]
    if (!Array.isArray(flat) || flat.length % 3 !== 0 || flat.length / 3 > MAX_OVERRIDES) return null
    for (let i = 0; i < flat.length; i += 3) {
      const col = flat[i], row = flat[i + 1]
      if (!Number.isInteger(col) || !Number.isInteger(row)) return null
      const key = `${col},${row}`
      if (extended && Object.hasOwn(overrides, key)) return null
      overrides[key] = pick(FINISHES, flat[i + 2])
    }

    const secondary = a[2] === -1 ? null : pick(families, a[2])
    if (secondary === undefined) return null
    const wMm = typeof a[9] === 'number' ? a[9] * 50 : NaN
    const hMm = typeof a[10] === 'number' ? a[10] * 50 : NaN

    // Version 1 overrides are "col,row" keys; sanitizeDesign converts them.
    const design = sanitizeDesign({
      v: Math.min(3, a[0]),
      shape: { recipe, drawing, reliefVersion: extended ? a[24] : a[0] === 6 ? 5 : a[0], borderMm: a[23], primary: pick(families, a[1]), secondary, blend: a[3], blendMode: pick(BLEND_MODES, a[4]), depth: a[5], softness: a[6], seed: a[7], controls },
      size: { outline: pick(OUTLINES, a[8]), widthMm: wMm, heightMm: hMm },
      wall: {
        arrangement: pick(ARRANGEMENTS, a[11]), finish: pick(FINISHES, a[12]), checker: [pick(FINISHES, a[13]), pick(FINISHES, a[14])],
        mix: { ivory: a[15], rust: a[16], dark: a[17] }, driftDirection: pick(DRIFTS, a[18]), shuffleSeed: a[19], jointMm: a[20], overrides,
      },
    })
    if (custom || drawn) return design && encodeDesign(design) === s ? design : null
    return extended && design && !hasNewFamily(design.shape) ? null : design
  } catch {
    return null
  }
}

/** `view` adds the wall, the fit, the room and its light (linkView.ts). Without it the link is the design alone. */
export function designLink(d: TileDesign, origin: string, view?: LinkView): string {
  return `${origin.replace(/\/+$/, '')}/design-your-tile?d=${encodeDesign(d)}${viewQuery(view)}`
}

/**
 * A short, stable name for a design, shown after "VISUALISATION STUDY" (for example "K7Q2").
 * FNV-1a over the share string, so the same link always gives the same code, in the browser and on the server.
 * Letter, digit, letter, digit (Crockford letters without I, L, O, U): it never spells a word and encodes
 * nothing about the tile, so it cannot read as a catalogue number. It is a name, not a key; the link is the key.
 */
export function studyCode(d: TileDesign): string {
  let h = 0x811c9dc5
  for (const ch of encodeDesign(d)) {
    h ^= ch.charCodeAt(0)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  const L = 'ABCDEFGHJKMNPQRSTVWXYZ', D = '0123456789'
  const a = L[h % 22]; h = Math.floor(h / 22)
  const b = D[h % 10]; h = Math.floor(h / 10)
  const c = L[h % 22]; h = Math.floor(h / 22)
  return a + b + c + D[h % 10]
}
