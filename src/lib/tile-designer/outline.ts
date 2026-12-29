/**
 * Tile designer: the tile's outline and sizes in plain numbers. No three.js here, so the controls can use it before
 * the 3D code has loaded. The solid is built in geometry.ts, whose conventions apply.
 */
import { MOULD } from './limits'
import type { Heightfield, SizeSpec } from './types'

const SQRT3 = Math.sqrt(3)

/** Sanitised size: square forces height = width; hexagon ignores heightMm. */
export function normSize(size: SizeSpec): SizeSpec {
  const fix = (v: number) => (Number.isFinite(v) ? Math.min(3000, Math.max(60, v)) : 300)
  const w = fix(size.widthMm)
  if (size.outline === 'square') return { outline: 'square', widthMm: w, heightMm: w }
  if (size.outline === 'hexagon') return { outline: 'hexagon', widthMm: w, heightMm: w }
  return { outline: 'rectangle', widthMm: w, heightMm: fix(size.heightMm) }
}

/** Bounding box of the tile in mm. */
export function tileBounds(size: SizeSpec): { widthMm: number; heightMm: number } {
  const s = normSize(size)
  if (s.outline === 'hexagon') return { widthMm: (s.widthMm * 2) / SQRT3, heightMm: s.widthMm }
  return { widthMm: s.widthMm, heightMm: s.heightMm }
}

function sdRoundRect(px: number, py: number, hw: number, hh: number, r: number): number {
  const qx = Math.abs(px) - hw + r
  const qy = Math.abs(py) - hh + r
  const ox = Math.max(qx, 0)
  const oy = Math.max(qy, 0)
  return Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0) - r
}

/** Exact signed distance to a flat-top hexagon of apothem a (negative inside). */
function sdHexFlat(px: number, py: number, a: number): number {
  const kx = -0.8660254037844386
  const ky = 0.5
  const kz = 0.5773502691896258
  px = Math.abs(px)
  py = Math.abs(py)
  const d = 2 * Math.min(kx * px + ky * py, 0)
  px -= d * kx
  py -= d * ky
  px -= Math.min(Math.max(px, -kz * a), kz * a)
  py -= a
  return Math.sqrt(px * px + py * py) * Math.sign(py)
}

/** Signed distance (mm) to the rounded tile outline; negative inside. */
export function outlineSignedDistance(size: SizeSpec): (x: number, y: number) => number {
  const s = normSize(size)
  const r = MOULD.edgeRadiusMm
  if (s.outline === 'hexagon') {
    const a = s.widthMm / 2
    return (x, y) => sdHexFlat(x, y, a - r) - r
  }
  const hw = s.widthMm / 2
  const hh = s.heightMm / 2
  return (x, y) => sdRoundRect(x, y, hw, hh, r)
}

/**
 * Signed distance (mm, negative inside) to the outline inset by insetMm, with its corners rounded to
 * cornerMm. Used for the relief zone, whose generous corner radius keeps the edge ramp free of creases.
 */
export function insetSignedDistance(size: SizeSpec, insetMm: number, cornerMm: number): (x: number, y: number) => number {
  const s = normSize(size)
  if (s.outline === 'hexagon') {
    const a = s.widthMm / 2 - insetMm
    const r = Math.min(cornerMm, a * 0.9)
    return (x, y) => sdHexFlat(x, y, a - r) - r
  }
  const hw = s.widthMm / 2 - insetMm
  const hh = s.heightMm / 2 - insetMm
  const r = Math.min(cornerMm, hw * 0.95, hh * 0.95)
  return (x, y) => sdRoundRect(x, y, hw, hh, r)
}

/** Tile outline polygon in mm, centred at 0,0, counter-clockwise, corners rounded to MOULD.edgeRadiusMm. */
export function tileOutline(size: SizeSpec): [number, number][] {
  const s = normSize(size)
  const r = MOULD.edgeRadiusMm
  const pts: [number, number][] = []
  const arc = (cx: number, cy: number, a0: number, a1: number, segs: number) => {
    for (let k = 0; k <= segs; k++) {
      const a = a0 + ((a1 - a0) * k) / segs
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)])
    }
  }
  if (s.outline === 'hexagon') {
    const a = s.widthMm / 2
    const cDist = (a - r) / Math.cos(Math.PI / 6)
    for (let k = 0; k < 6; k++) {
      const th = (k * Math.PI) / 3
      arc(cDist * Math.cos(th), cDist * Math.sin(th), th - Math.PI / 6, th + Math.PI / 6, 8)
    }
    return pts
  }
  const hw = s.widthMm / 2 - r
  const hh = s.heightMm / 2 - r
  arc(hw, -hh, -Math.PI / 2, 0, 12)
  arc(hw, hh, 0, Math.PI / 2, 12)
  arc(-hw, hh, Math.PI / 2, Math.PI, 12)
  arc(-hw, -hh, Math.PI, (Math.PI * 3) / 2, 12)
  return pts
}

/** Grid node coordinates of a heightfield: node i sits at x = (i - (nx - 1) / 2) * cellMm. */
export function gridOrigin(hf: Pick<Heightfield, 'nx' | 'ny' | 'cellMm'>): { x0: number; y0: number } {
  return { x0: (-(hf.nx - 1) * hf.cellMm) / 2, y0: (-(hf.ny - 1) * hf.cellMm) / 2 }
}
