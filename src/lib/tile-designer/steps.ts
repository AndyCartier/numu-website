/**
 * Tile designer: controls that move in whole steps.
 * Some patterns only make sense in whole counts (3 or 4 ribs, never 3.4), because whole motifs must fit
 * the tile. Their sliders run over an evenly spaced ladder of counts that depends on the tile size.
 * The geometry in heightfield.ts and the slider in the interface read the same ladder from here.
 */
import { controlsFor } from './families'
import { normSize, tileBounds } from './outline'
import { clampBorderMm, MOULD } from './limits'
import type { FamilyId, ShapeSpec, SizeSpec } from './types'

const SQRT3 = Math.sqrt(3)
const FEAT = MOULD.minFeatureMm + 3

export type Spans = {
  hex: boolean
  borderMm: number
  /** Tile width (across flats for a hexagon) and height. */
  W: number
  H: number
  /** Bounding box. */
  bbW: number
  bbH: number
  /** Distances at which neighbouring tiles repeat. */
  spanX: number
  spanY: number
}

export type GridCount = { cols: number; rows: number }

export function spansOf(size: SizeSpec, borderMm?: number): Spans {
  const s = normSize(size)
  const bb = tileBounds(s)
  const hex = s.outline === 'hexagon'
  return {
    hex,
    borderMm: clampBorderMm(borderMm),
    W: s.widthMm,
    H: s.heightMm,
    bbW: bb.widthMm,
    bbH: bb.heightMm,
    spanX: hex ? (s.widthMm * SQRT3) / 2 : s.widthMm,
    spanY: hex ? s.widthMm / 2 : s.heightMm,
  }
}

/** The rung of a ladder at slider position v. Every rung gets the same share of the slider. */
export function rung<T>(ladder: readonly T[], v: number): T {
  return ladder[Math.min(ladder.length - 1, Math.max(0, Math.floor(v * ladder.length + 1e-9)))]
}

const counts = (from: number, to: number) => Array.from({ length: Math.max(1, to - from + 1) }, (_, i) => from + i)

/** Ribs across the shorter side. */
export function ribCounts(s: Spans): number[] {
  const short = ribSpan(s)
  const max = Math.max(1, Math.floor((short * 0.38) / FEAT))
  return counts(Math.min(max, Math.max(2, Math.round(short / 150))), max)
}
export const ribSpan = (s: Spans) => (s.hex ? s.spanX : Math.min(s.W, s.H))

/**
 * Rib wave vectors (in ribs per mm) from upright to level. Without a border the ribs must meet the next tile,
 * so only directions that repeat with the tile are offered; they step by two ribs so Rhythm runs on too.
 */
export function ribDirections(s: Spans, count: number): { kx: number; ky: number }[] {
  const pitch = ribSpan(s) / count
  const wrapY = s.hex ? s.W : s.H
  const up = { kx: Math.max(1, Math.round(s.spanX / pitch)) / s.spanX, ky: 0 }
  const maxLevel = Math.max(1, Math.floor((s.spanY * 0.38) / FEAT))
  const level = { kx: 0, ky: Math.min(maxLevel, Math.max(1, Math.round(s.spanY / pitch))) / s.spanY }
  const between: { kx: number; ky: number; angle: number }[] = []
  for (let q = 2; q <= 24; q += 2)
    for (let p = 0; p <= 36; p += 2) {
      const ky = q / wrapY
      const kx = s.hex ? (p - q / 2) / s.spanX : p / s.spanX
      if (kx <= 0) continue
      const k = Math.hypot(kx, ky)
      if (k * pitch < 0.74 || k * pitch > 1.36 || k > 0.38 / FEAT) continue
      const angle = Math.atan2(ky, kx)
      if (angle < 0.2 || angle > Math.PI / 2 - 0.2) continue
      between.push({ kx, ky, angle })
    }
  between.sort((a, b) => a.angle - b.angle)
  return [up, ...between, level]
}

/** Cushions across the shorter side. Like the pockets below, the same with or without a border. */
export function cushionCounts(s: Spans): number[] {
  return counts(1, Math.min(4, Math.max(1, Math.floor((Math.min(s.bbW, s.bbH) - 2 * MOULD.borderMm) / 72))))
}

/** Grids of whole, nearly square modules, from one large module to many of at least minPitch. */
export function moduleGrids(spanX: number, spanY: number, minPitch: number): GridCount[] {
  const nx = Math.max(1, Math.floor(spanX / minPitch + 1e-9)), ny = Math.max(1, Math.floor(spanY / minPitch + 1e-9))
  const all: GridCount[] = []
  for (let p = Math.min(spanX, spanY); p > minPitch * 0.9; p -= 1) {
    const cols = Math.min(nx, Math.max(1, Math.round(spanX / p))), rows = Math.min(ny, Math.max(1, Math.round(spanY / p)))
    const last = all[all.length - 1]
    if (!last || last.cols !== cols || last.rows !== rows) all.push({ cols, rows })
  }
  const square = all.filter(({ cols, rows }) => {
    const r = spanX / cols / (spanY / rows)
    return r < 1.36 && r > 1 / 1.36
  })
  return square.length > 1 ? square : all
}

export const quarterGrids = (s: Spans) => moduleGrids(s.spanX, s.spanY, 98)

/** Radii at which whole arcs fit, smallest first. */
export function arcCounts(s: Spans): number[] {
  const span = Math.min(s.spanX, s.spanY)
  return counts(Math.max(1, Math.ceil(span / 300)), Math.max(2, Math.floor(span / 84))).reverse()
}

/** Whole lattices of cells for a tile without a border, smallest cells first. */
export function cellGrids(s: Spans): GridCount[] {
  const cols = Math.max(1, Math.round(s.spanX / 155)), pairs = Math.max(1, Math.round(s.spanY / (155 * SQRT3)))
  const dx = Math.max(0, Math.round(s.spanX / 65) - cols), dy = Math.max(0, Math.round(s.spanY / (65 * SQRT3)) - pairs)
  const n = Math.max(dx, dy)
  return Array.from({ length: n + 1 }, (_, i) => ({
    cols: cols + (n ? Math.round((dx * (n - i)) / n) : 0),
    rows: 2 * (pairs + (n ? Math.round((dy * (n - i)) / n) : 0)),
  }))
}

/** Space kept free around the pockets of a coffer, outside the ribs' own half width. */
export const cofferInset = (s: Spans) => (s.borderMm ? s.borderMm + 24 : 0)
const COFFER_PITCH = 62

export const cofferGrids = (s: Spans) => {
  const inset = MOULD.borderMm + 24
  return moduleGrids(s.bbW - 2 * inset, s.bbH - 2 * inset, COFFER_PITCH)
}

/** A hexagonal tile always takes hexagonal pockets; square ones do not fit it. */
export const isHoneycomb = (s: Spans, layout: number) => s.hex || layout >= 0.5

export type HexGroup = { pitch: number; at: [number, number][] }

/** Groups of whole, regular hexagons on one honeycomb lattice, centred in the tile, few to many. */
export function hexGroups(s: Spans): HexGroup[] {
  const inset = MOULD.borderMm + 24
  // Groups are chosen for the widest border, then let out as the border narrows.
  const extra = 2 * (inset - cofferInset(s))
  const out: HexGroup[] = []
  if (s.hex) {
    // Flat-topped like the tile: one, then three round the centre, then full rings.
    const w = s.W - 2 * inset
    const add = (at: [number, number][], pitch: number) => { if (pitch >= COFFER_PITCH * 0.9 || !out.length) out.push({ pitch: (pitch * (w + extra)) / w, at }) }
    add([[0, 0]], w)
    add([0, 1, 2].map(t => { const a = (t * 2 * Math.PI) / 3; return [Math.cos(a) / SQRT3, Math.sin(a) / SQRT3] as [number, number] }), w / 2.31)
    for (let ring = 1; ring < 5; ring++) {
      const at: [number, number][] = []
      for (let q = -ring; q <= ring; q++)
        for (let r = Math.max(-ring, -q - ring); r <= Math.min(ring, -q + ring); r++) at.push([(q * SQRT3) / 2, r + q / 2])
      add(at, w / (2 * ring + 1))
    }
    return out
  }
  const w = s.bbW - 2 * inset, h = s.bbH - 2 * inset
  for (let rows = 1; rows < 12; rows++) {
    // Pointed tops: rows interlock, so a row takes 0.87 of a pitch after the first.
    const tall = h / ((SQRT3 / 2) * (rows - 1) + 2 / SQRT3)
    if (rows > 1 && tall < COFFER_PITCH) break
    const even = rows % 2 === 0
    const total = (mid: number) => (even ? rows * mid : rows * mid - Math.floor((rows + 1) / 4) * 2)
    // The row length that leaves the least plain frame around the group.
    let mid = 1
    let p = 0
    for (let m = 1; m < 24; m++) {
      const fit = Math.min(tall, w / (m + (even ? 0.5 : 0)))
      if (m > 1 && fit < COFFER_PITCH) break
      if (total(m) * fit * fit > total(mid) * p * p) { mid = m; p = fit }
    }
    // Two staggered rows of a few pockets look lopsided; long rows do not.
    if (even && mid < 4) continue
    const at: [number, number][] = []
    for (let j = 0; j < rows; j++) {
      const y = (j - (rows - 1) / 2) * (SQRT3 / 2)
      const off = even ? (j % 2 ? 0.25 : -0.25) : 0
      const n = !even && Math.abs(j - (rows - 1) / 2) % 2 === 1 ? mid - 1 : mid
      for (let i = 0; i < n; i++) at.push([i - (n - 1) / 2 + off, y])
    }
    out.push({ pitch: Math.min((h + extra) * (tall / h), (w + extra) / (mid + (even ? 0.5 : 0))), at })
  }
  return out
}

/**
 * How many evenly spaced stops a control has on this tile: null when it moves continuously, 1 when this tile
 * leaves no choice (the control can be hidden). Stop i of n sits at slider value i / (n - 1).
 */
export function controlStops(shape: ShapeSpec, id: FamilyId, key: string, size: SizeSpec): number | null {
  if (shape.reliefVersion === undefined) return null
  const s = spansOf(size, shape.borderMm)
  const ct = controlsFor(shape, id)
  switch (`${id}.${key}`) {
    case 'fluted.ribs': return ribCounts(s).length
    case 'fluted.direction': return s.borderMm ? null : ribDirections(s, rung(ribCounts(s), ct.ribs)).length
    case 'pillow.cushions': return cushionCounts(s).length
    case 'cell.size':
    case 'voronoi.cellSize': return s.borderMm ? null : cellGrids(s).length
    case 'coffer.pockets': return (isHoneycomb(s, ct.layout) ? hexGroups(s) : cofferGrids(s)).length
    case 'coffer.layout': return s.hex ? 1 : 2
    case 'arc.scale': return arcCounts(s).length
    case 'arc.facing': return 3
    case 'quarter.motifSize': return quarterGrids(s).length
    default: return null
  }
}
