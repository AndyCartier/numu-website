/**
 * Tile designer: the relief heightfield.
 *
 * Grid convention: node (i, j) sits at x = (i - (nx - 1) / 2) * cellMm, y = (j - (ny - 1) / 2) * cellMm,
 * tile centred at 0,0. nx, ny are chosen so the grid covers the tile bounding box (widthMm x heightMm
 * of the Heightfield are the bounding box, not the grid extent). Outside the outline: height 0, mask 0.
 *
 * Pipeline (always, for any control values):
 *  1. Each family is resolved to legal millimetre parameters (clamped) and filled as a unit field 0..1,
 *     scaled to its "Bold" amplitude (at most 25 mm and at most half its own feature width).
 *     From version 4 on, a control either moves the geometry continuously or steps through whole counts
 *     (steps.ts). Two height fields of one family are never mixed.
 *  2. Blend: 'fade' crossfades primary to secondary along the tile's long axis (blend = where),
 *     'layer' adds the secondary over the primary at 0 to 80% of its own amplitude (blend = amount;
 *     links before version 4 start at 35%);
 *     the primary gives way first if the sum would pass the depth limit, so both stay readable.
 *  3. Frame: flat border and rounded ramp. At zero, filter across the seam on a padded grid instead.
 *  4. Slope limit (Lipschitz cone, keeps draft well above 6 deg).
 *  5. Flat-disc opening and closing (18.5 mm disc): no raised feature or gap narrower than the minimum.
 *     The first pass applies it only near the edge (the family profiles are drawn legal and a flat disc
 *     would facet their gentle slopes); later passes apply it everywhere if the result is not clean.
 *  6. Area opening (no islands or pits under 800 mm2), then paraboloid opening and closing (rolling
 *     ball, radius from softness, never under 6.8 mm): no convex or concave radius below the minimum.
 *  7. Light blur, edge fillet, then measured with the mould check on the result: the whole relief is
 *     scaled so every feature's height is at most 0.485 of its width at half height, and at most 24.9 mm.
 *     This scaled result is Bold; depth then eases it down toward Whisper (at least 4 mm or 0.3 of Bold).
 * Recheck the selected depth after scaling.
 */
import { controlsFor } from './families'
import { gridOrigin, insetSignedDistance, normSize, outlineSignedDistance, tileBounds } from './outline'
import { FRAME_FADE_MM, MOULD, shapeBorderMm } from './limits'
import { checkMould, inwardDistance, measureFeatures, surfaceStats } from './mouldCheck'
import { hash2i, makeSoftField, mulberry32 } from './noise'
import { patternField } from './patterns/field'
import { builderField } from './builder'
import { drawingField } from './drawing/field'
import { isNewFamily, type NewFamilyId } from './patterns/ids'
import { arcCounts, cellGrids, cofferGrids, cofferInset, cushionCounts, hexGroups, isHoneycomb, quarterGrids, ribCounts, ribDirections, ribSpan, rung, type GridCount } from './steps'
import type { FamilyId, Heightfield, ShapeSpec, SizeSpec } from './types'

const SQRT3 = Math.sqrt(3)
/** Concave fillet where the relief leaves the flat border (a little over the 12 mm limit, for margin). */
const EDGE_FILLET = MOULD.edgeRadiusMm + 2
/** Ramp slope after the fillet (rise per mm), about 52 degrees. */
const EDGE_SLOPE = 1.3
/** Design width target for features at half height (limit 15, margin for sampling). */
const FEAT = MOULD.minFeatureMm + 3
/** Flat disc radius for the width filters. */
const DISC = (MOULD.minFeatureMm + 3.5) / 2
/** Corner radius of the relief zone in plan, so the edge ramp turns corners without a hip crease. */
const ZONE_CORNER = 40
/** Raised islands or pits smaller than this (mm2) are flattened away. */
const MIN_ISLAND_MM2 = 800
const R_CRISP = MOULD.minRadiusMm + 0.8
const R_SOFT = 20
const RATIO = MOULD.maxDepthToWidth * 0.97
const MAX_DEPTH = MOULD.maxDepthMm - 0.1
/** Layer blend: the secondary family's share of its own Bold amplitude at blend 0 and blend 1. */
const LAYER_MIN = 0.35
const LAYER_MAX = 0.8
/** Depth 0 (Whisper) keeps at least this much relief, so no setting leaves a flat tile. */
const WHISPER_MM = 4
const WHISPER_MIN = 0.3
/** Inward distance from the relief zone edge within which the first pass still applies the width filters. */
const EDGE_BAND = 45

/**
 * Fraction of the Bold relief shown at a depth setting. Eased so the middle of the slider already reads
 * clearly (0.6 gives about 0.85 of Bold) while 0 still keeps a visible Whisper.
 */
function depthFactor(boldMm: number, depth: number): number {
  const whisper = boldMm > 0 ? clamp(WHISPER_MM / boldMm, WHISPER_MIN, 1) : 1
  return lerp(whisper, 1, 1 - Math.pow(1 - clamp(depth, 0, 1), 1.6))
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const sstep = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
const r1 = (v: number) => Math.round(v * 10) / 10
/**
 * Math.hypot for two numbers, to the bit (the same scaled sum V8 computes: divide by the larger magnitude,
 * sum the squares, take the root, scale back), without the cost of a variadic call in the inner loops.
 */
function hypot2(x: number, y: number): number {
  x = Math.abs(x)
  y = Math.abs(y)
  const m = x > y ? x : y
  if (m === 0 || m === Infinity || m !== m) return Math.hypot(x, y)
  const a = x / m
  const b = y / m
  return Math.sqrt(a * a + b * b) * m
}

/** Edge envelope height at inward distance dRel past the flat border. */
function envelope(dRel: number): number {
  if (dRel <= 0) return 0
  const d1 = (EDGE_FILLET * EDGE_SLOPE) / Math.sqrt(1 + EDGE_SLOPE * EDGE_SLOPE)
  if (dRel < d1) return EDGE_FILLET - Math.sqrt(EDGE_FILLET * EDGE_FILLET - dRel * dRel)
  const e1 = EDGE_FILLET - Math.sqrt(EDGE_FILLET * EDGE_FILLET - d1 * d1)
  return e1 + EDGE_SLOPE * (dRel - d1)
}
/** Inverse of envelope: inward distance past the border where the envelope reaches height z. */
function envelopeInv(z: number): number {
  if (z <= 0) return 0
  const d1 = (EDGE_FILLET * EDGE_SLOPE) / Math.sqrt(1 + EDGE_SLOPE * EDGE_SLOPE)
  const e1 = EDGE_FILLET - Math.sqrt(EDGE_FILLET * EDGE_FILLET - d1 * d1)
  if (z <= e1) return Math.sqrt(EDGE_FILLET * EDGE_FILLET - (EDGE_FILLET - z) * (EDGE_FILLET - z))
  return d1 + (z - e1) / EDGE_SLOPE
}

/**
 * Cross-section of a rib or groove wall, in units of A (0..1).
 * u = distance past the half-height line toward the low side (mm). Straight flank of slope k,
 * flat top and flat floor, joined by parabolic fillets of radius rc. Requires A >= k * k * rc.
 */
function wallProfile(u: number, A: number, k: number, rc: number): number {
  const ut = -A / (2 * k)
  const ub = A / (2 * k)
  const f = (k * rc) / 2
  let h: number
  if (u <= ut - f) h = A
  else if (u < ut + f) {
    const x = u - ut + f
    h = A - (x * x) / (2 * rc)
  } else if (u <= ub - f) h = A / 2 - k * u
  else if (u < ub + f) {
    const x = ub + f - u
    h = (x * x) / (2 * rc)
  } else h = 0
  return h / A
}

/**
 * Deepest legal amplitude and a pleasant wall slope for ribs and grooves whose narrower side is m mm wide
 * at half height: flat crest and floor wide enough for the fillets (so the rolling ball never lowers a
 * crest), relief at most half the width, at most 25 mm.
 */
function pickAmplitude(m: number, rc: number, cap: number = MOULD.maxDepthMm, kPref = 1.3): { A: number; k: number } {
  const Acap = Math.min(cap, 0.5 * m)
  let best = { A: 0, k: 1 }
  for (let k = 0.2; k <= 2.0001; k += 0.05) {
    const Ak = Math.min(Acap, k * (m - k * rc))
    if (Ak < k * k * rc) continue
    if (Ak > best.A + 0.05 || (Math.abs(Ak - best.A) <= 0.05 && Math.abs(k - kPref) < Math.abs(best.k - kPref))) best = { A: Ak, k }
  }
  if (best.A <= 0) {
    const A = Math.max(0.5, Math.min(Acap, m * 0.1))
    best = { A, k: Math.sqrt(A / rc) }
  }
  return best
}

type Ctx = {
  borderMm: number
  hex: boolean
  /** widthMm (across flats for hexagons). */
  W: number
  H: number
  bbW: number
  bbH: number
  /** Distances that neighbouring tiles of the same size repeat at, used to make patterns run on. */
  spanX: number
  spanY: number
  zoneHalfX: number
  zoneHalfY: number
  seed: number
  soft: number
}
/** live: nodes inside the relief zone; families only fill those (everything else is flattened by the edge). */
type Grid = { nx: number; ny: number; c: number; x0: number; y0: number; dIn: Float32Array; live: Uint8Array }
type Params = { [name: string]: number | string | boolean | Params }
type Resolved = { params: Params; ampMm: number; fill: (g: Grid, out: Float32Array) => void }

function makeCtx(size: SizeSpec, seed: number, soft: number, borderMm: number): Ctx {
  const s = normSize(size)
  const bb = tileBounds(s)
  const hex = s.outline === 'hexagon'
  return {
    hex,
    W: s.widthMm,
    H: s.heightMm,
    bbW: bb.widthMm,
    bbH: bb.heightMm,
    spanX: hex ? (s.widthMm * SQRT3) / 2 : s.widthMm,
    spanY: hex ? s.widthMm / 2 : s.heightMm,
    borderMm,
    zoneHalfX: bb.widthMm / 2 - borderMm,
    zoneHalfY: bb.heightMm / 2 - borderMm,
    seed: Math.floor(Number.isFinite(seed) ? seed : 1),
    soft,
  }
}

function forEachNode(g: Grid, fn: (k: number, x: number, y: number) => void) {
  for (let j = 0; j < g.ny; j++) {
    const y = g.y0 + j * g.c
    for (let i = 0; i < g.nx; i++) {
      const k = j * g.nx + i
      if (g.live[k]) fn(k, g.x0 + i * g.c, y)
    }
  }
}

/* ---------------------------------------------------------------- families */

function resolveFluted(ct: Record<string, number>, cx: Ctx): Resolved {
  const f = lerp(0.38, 0.62, ct.weight)
  const pMin = FEAT / Math.min(f, 1 - f)
  // The "More" end stops at ribs and grooves about 24 mm wide, so the relief never washes out.
  const pDes = lerp(115, Math.max(pMin, 24 / Math.min(f, 1 - f)), ct.ribs)
  const upright = ct.direction < 0.5
  const span = upright ? cx.spanX : cx.spanY
  const nMax = 2 * Math.floor(span / (2 * pMin))
  let n: number
  let P: number
  if (nMax < 2) {
    n = 1
    P = Math.max(span, pMin)
  } else {
    n = clamp(2 * Math.round(span / (2 * pDes)), 2, nMax)
    P = span / n
  }
  const feature = Math.min(f, 1 - f) * P
  const rc = filletRadius(cx.soft)
  // Crisp flutes stop a little short of the deepest legal groove, so they never read as slots.
  const crispCap = lerp(0.85, 1, clamp(cx.soft / 0.5, 0, 1))
  const { A, k: slope } = pickAmplitude(feature, rc, crispCap * Math.min(MOULD.maxDepthMm, 0.5 * feature), 1.15)
  const a = (f * P) / 2
  const alt = n === 1 && !cx.borderMm ? 0 : ct.rhythm
  return {
    params: {
      family: 'fluted',
      direction: upright ? 'upright' : 'level',
      periodMm: r1(P),
      ribsPerRepeat: n,
      ribWidthAtHalfHeightMm: r1(f * P),
      grooveWidthAtHalfHeightMm: r1((1 - f) * P),
      wallSlopeDeg: r1((Math.atan(slope) * 180) / Math.PI),
      alternateLowerBy: r1(0.45 * alt),
      runsOn: n >= 2 || span >= pMin,
    },
    ampMm: A,
    fill(g, out) {
      forEachNode(g, (k, x, y) => {
        const u = upright ? x : y
        const t = u / P - 0.5
        const kk = Math.round(t)
        const dd = Math.abs(t - kk) * P
        let v = wallProfile(dd - a, A, slope, rc)
        if (alt > 0 && ((kk % 2) + 2) % 2 === 1) v *= 1 - 0.45 * alt
        out[k] = v
      })
    },
  }
}

/** Version 4 flutes: whole ribs across the shorter side, turned as one set. */
function turnedFlutes(ct: Record<string, number>, cx: Ctx): Resolved {
  const count = rung(ribCounts(cx), ct.ribs)
  const pitch = ribSpan(cx) / count
  const spanY = cx.hex && cx.borderMm ? cx.H : cx.spanY
  const nX = Math.max(1, Math.round(cx.spanX / pitch)), nY = Math.max(1, Math.round(spanY / pitch))
  const f = lerp(0.38, 0.62, ct.weight)
  let kx: number
  let ky: number
  let phase: number
  if (cx.borderMm) {
    // Within a frame the ribs turn freely, centred on the tile, with a full rib against each side.
    const angle = (ct.direction * Math.PI) / 2
    const inset = 2 * (cx.borderMm + 12)
    const P = lerp((cx.spanX - inset) / (nX - 1 + f), (spanY - inset) / (nY - 1 + f), ct.direction)
    kx = Math.cos(angle) / P
    ky = Math.sin(angle) / P
    phase = lerp(nX % 2 ? 0 : 0.5, nY % 2 ? 0 : 0.5, ct.direction)
  } else {
    ;({ kx, ky } = rung(ribDirections(cx, count), ct.direction))
    // A groove, never a rib, lies on the joint between two tiles.
    phase = kx && ky ? 0.5 : Math.round(kx * cx.spanX + ky * cx.spanY) % 2 ? 0 : 0.5
  }
  const P = 1 / hypot2(kx, ky)
  const feature = Math.min(f, 1 - f) * P
  const rc = filletRadius(cx.soft)
  const crispCap = lerp(0.85, 1, clamp(cx.soft / 0.5, 0, 1))
  const { A, k: slope } = smoothAmplitude(feature, rc, crispCap * Math.min(MOULD.maxDepthMm, 0.5 * feature), 1.15)
  const a = (f * P) / 2
  const alt = 0.45 * ct.rhythm
  return {
    params: {
      family: 'fluted', ribsAcross: nX, ribsDown: nY, directionDeg: r1((Math.atan2(ky, kx) * 180) / Math.PI), periodMm: r1(P),
      ribWidthAtHalfHeightMm: r1(f * P), grooveWidthAtHalfHeightMm: r1((1 - f) * P), alternateLowerBy: r1(alt),
    },
    ampMm: A,
    fill(g, out) {
      const straight = !cx.borderMm && !(kx && ky)
      // The corners of a framed hexagon are too narrow for a rib of their own.
      const reach = cx.hex && cx.borderMm ? lerp(cx.spanX, cx.W, ct.direction) / 2 : Infinity
      forEachNode(g, (k, x, y) => {
        if (straight) {
          // Count ribs from the middle of each tile, so an odd set alternates alike on every tile.
          x = wrap(x, cx.spanX)
          y = wrap(y, cx.spanY)
        }
        const t = x * kx + y * ky - phase
        const kk = Math.round(t)
        const v = wallProfile(Math.abs(t - kk) * P - a, A, slope, rc)
        out[k] = Math.abs(kk + phase) * P > reach ? 0 : kk & 1 ? v * (1 - alt) : v
      })
    },
  }
}

/** Smooth superellipse norm (1 on the boundary). */
function seNorm(x: number, y: number, m: number): number {
  return Math.pow(Math.pow(Math.abs(x), m) + Math.pow(Math.abs(y), m), 1 / m)
}
/** Smooth flat-top hexagon norm with apothem 1 (m = 2 gives a circle, larger m approaches the hexagon). */
function hexNorm(x: number, y: number, m: number): number {
  const a = Math.abs(y)
  const b = Math.abs(0.8660254037844386 * x + 0.5 * y)
  const c = Math.abs(0.8660254037844386 * x - 0.5 * y)
  const s = Math.pow(a, m) + Math.pow(b, m) + Math.pow(c, m)
  return Math.pow(s / (1 + 2 * Math.pow(0.5, m)), 1 / m)
}

const wrap = (x: number, period: number) => x - period * Math.round(x / period)

/** Repeat whole tiles in the filter padding. Hexagon columns alternate by half a height. */
function forEachTileNode(g: Grid, cx: Ctx, fn: (k: number, x: number, y: number) => void) {
  if (cx.borderMm) return forEachNode(g, fn)
  forEachNode(g, (k, x, y) => {
    y = wrap(y, cx.H)
    if (!cx.hex) return fn(k, wrap(x, cx.W), y)
    if (SQRT3 * Math.abs(x) + Math.abs(y) > cx.W) {
      x -= Math.sign(x) * cx.spanX
      y = wrap(y - cx.spanY, cx.H)
    }
    fn(k, x, y)
  })
}

/** Fit a grid of whole motifs between the sloping sides, easing the turn at the widest row. */
function gridX(cx: Ctx, x: number, y: number): number {
  if (!cx.hex || cx.borderMm) return x
  const turn = MOULD.edgeRadiusMm
  const inset = Math.abs(y) < turn ? (y * y / turn + turn) / 2 : Math.abs(y)
  return x * cx.W / (cx.W - inset)
}

function resolvePillow(ct: Record<string, number>, cx: Ctx, count?: number): Resolved {
  const zx = 2 * cx.zoneHalfX
  const zy = 2 * cx.zoneHalfY
  const short = Math.min(zx, zy)
  const nShortMax = Math.max(1, Math.floor(short / 72))
  const n = count ?? Math.min(1 + Math.round(ct.cushions * 3), nShortMax)
  const m = lerp(2, 7, ct.plan)
  // Gentle is a plain paraboloid dome; Full is a puffed cushion: rounded shoulders and a crowned top
  // (a share of plain dome is mixed in so the top never reads as a flat plateau).
  const kExp = lerp(2, count ? 7 : 5.5, ct.fullness)
  const pw = lerp(1, 0.8, ct.fullness)
  const crown = lerp(0, 0.4, ct.fullness)
  const life = ct.life
  // Lively cushions lean to one side and, in a group, rise to different heights.
  const lean = count ? 0.3 : n === 1 ? 0.16 : 0.2
  const sink = count ? 0.45 + 0.25 * Math.max(0, ct.life - 0.25) : 0.2
  const rnd = mulberry32(cx.seed * 131 + 7)
  const leanBy = (half: number) => {
    const r = rnd() * 2 - 1
    return life * lean * half * (count ? Math.sign(r) * (0.55 + 0.45 * Math.abs(r)) : r)
  }
  type Cell = { cx: number; cy: number; a: number; b: number; amp: number; ox: number; oy: number }
  const cells: Cell[] = []
  const ncx = n === 1 ? 1 : Math.round(zx * n / short)
  const ncy = n === 1 ? 1 : Math.round(zy * n / short)
  let seam = 0
  let A: number
  if (n === 1) {
    const a = cx.hex ? cx.W / 2 - cx.borderMm : zx / 2
    const b = zy / 2
    cells.push({ cx: 0, cy: 0, a, b, amp: 1, ox: leanBy(a), oy: leanBy(b) })
    A = Math.min(MOULD.maxDepthMm, 0.5 * Math.min(a, b))
  } else {
    seam = 9
    // On flush tiles reserve seams only between cushions.
    const extra = cx.borderMm ? 0 : seam
    const hx = (zx / 2 + extra) / ncx
    const hy = (zy / 2 + extra) / ncy
    for (let j = 0; j < ncy; j++) {
      for (let i = 0; i < ncx; i++) {
        const a = hx - seam
        const b = hy - seam
        cells.push({
          cx: -zx / 2 - extra + hx * (2 * i + 1),
          cy: -zy / 2 - extra + hy * (2 * j + 1),
          a,
          b,
          amp: 1 - sink * life * rnd(),
          ox: leanBy(a),
          oy: leanBy(b),
        })
      }
    }
    const ab = Math.min(hx, hy) - seam
    // Radius where the cushion profile crosses half height (bisection; the profile falls monotonically).
    const prof = (rr: number) => (1 - crown) * Math.pow(Math.max(0, 1 - Math.pow(rr, kExp)), pw) + crown * (1 - rr * rr)
    let lo = 0
    let hi = 1
    for (let it = 0; it < 30; it++) {
      const mid = (lo + hi) / 2
      if (prof(mid) > 0.5) lo = mid
      else hi = mid
    }
    const half = (lo + hi) / 2
    const cushionW = 2 * ab * half
    const seamW = 2 * seam + 2 * ab * (1 - half)
    A = Math.min(MOULD.maxDepthMm, 0.5 * Math.min(cushionW, seamW))
  }
  if (count) A *= 1 - 0.4 * Math.pow(1 - ct.fullness, 1.2)
  const wobble = makeSoftField(cx.seed + 3, Math.max(120, short * 0.9), 3)
  const norm = cx.hex && n === 1 ? hexNorm : seNorm
  return {
    params: {
      family: 'pillow',
      cushionsAcross: n,
      cushionCount: cells.length,
      planExponent: r1(m),
      shoulderExponent: r1(kExp),
      puffExponent: Math.round(pw * 100) / 100,
      seamHalfWidthMm: seam,
      cushionSemiAxesMm: `${r1(cells[0].a)} x ${r1(cells[0].b)}`,
      life: r1(life),
    },
    ampMm: A,
    fill(g, out) {
      forEachTileNode(g, cx, (k, x, y) => {
        if (n > 1) x = gridX(cx, x, y)
        // The supports never overlap. Only the cell under this sample can contribute.
        const i = clamp(Math.floor((x / zx + 0.5) * ncx), 0, ncx - 1)
        const j = clamp(Math.floor((y / zy + 0.5) * ncy), 0, ncy - 1)
        const cl = cells[j * ncx + i]
        const lx = (x - cl.cx) / cl.a
        const ly = (y - cl.cy) / cl.b
        const r0 = norm(lx, ly, m)
        if (r0 >= 1) return
        const w = 1 - r0 * r0
        const sx = lx - (cl.ox / cl.a) * w
        const sy = ly - (cl.oy / cl.b) * w
        const r = Math.min(1, norm(sx, sy, m))
        if (count) {
          // The side it leans away from eases into a long slope; the other keeps its full shoulder.
          const reach = Math.hypot(cl.ox / cl.a, cl.oy / cl.b) || 1
          const away = sstep(0.5 - 0.5 * (sx * cl.ox / cl.a + sy * cl.oy / cl.b) / reach)
          const slope = lerp(kExp, 1.7, 0.9 * life * away)
          const soft = lerp(crown, 0, 0.9 * life * away)
          out[k] = cl.amp * ((1 - soft) * Math.pow(1 - Math.pow(r, slope), lerp(pw, 1.15, 0.9 * life * away)) + soft * (1 - r * r))
          return
        }
        const v = cl.amp * ((1 - crown) * Math.pow(1 - Math.pow(r, kExp), pw) + crown * (1 - r * r))
        out[k] = v * (1 + life * 0.06 * wobble(x, y) * w)
      })
    },
  }
}

function resolveTerrace(ct: Record<string, number>, cx: Ctx): Resolved {
  // Few, tall steps read as terraces; many thin ones read as ripples. 2 to 5 steps, each at least 5 mm at Bold.
  const N = 2 + Math.round(ct.steps * 3)
  const sigma = lerp(170, 90, ct.scale)
  // Lively flow and scattered rise are capped: past these the plateaus turn into diagonal bands.
  const flow = Math.min(ct.flow, 0.5)
  const rise = Math.min(ct.rise, 0.7)
  const rnd = mulberry32(cx.seed * 977 + 31)
  const zx = cx.zoneHalfX
  const zy = cx.zoneHalfY
  type Blob = { x: number; y: number; ia: number; ib: number; c: number; s: number; a: number }
  const blobs: Blob[] = []
  const mk = (x: number, y: number, sa: number, sb: number, th: number, a: number) =>
    blobs.push({ x, y, ia: 1 / (sa * sa), ib: 1 / (sb * sb), c: Math.cos(th), s: Math.sin(th), a })
  // A smooth factor per pair of parallel sides keeps the outer plateau continuous at all edges.
  const axes = cx.hex
    ? [[0, 2 / cx.W], [SQRT3 / cx.W, 1 / cx.W], [SQRT3 / cx.W, -1 / cx.W]]
    : [[1 / zx, 0], [0, 1 / zy]]
  const sc = Math.min(zx, zy)
  const wc = 1.4 * (1 - rise)
  if (wc > 0.01) mk((rnd() - 0.5) * 0.2 * zx, (rnd() - 0.5) * 0.2 * zy, sc * 0.62, sc * 0.62 * (1 + 0.3 * flow), rnd() * Math.PI, wc)
  const area = 4 * zx * zy
  const count = (area / (Math.PI * sigma * sigma)) * (0.6 + 1.0 * flow)
  const K = clamp(Math.round(count), 2, 24)
  for (let t = 0; t < K; t++) {
    const s = sigma * (0.7 + 0.6 * rnd())
    const an = 1 + flow * 0.9 * rnd()
    mk((rnd() * 2 - 1) * zx * 0.9, (rnd() * 2 - 1) * zy * 0.9, s * an, s / Math.sqrt(an), rnd() * Math.PI, (0.35 + 0.65 * rnd()) * (0.3 + 0.7 * rise + 0.3 * flow))
  }
  const A = Math.min(MOULD.maxDepthMm, N * 8)
  const rcT = filletRadius(cx.soft)
  const hs = A / N
  // Soft risers: about 45 degrees at most, gentler when the fillets are large.
  const kT = Math.min(1.0, Math.sqrt(hs / rcT))
  const wr = hs / kT / 2 + (kT * rcT) / 2
  return {
    params: { family: 'terrace', steps: N, blobSizeMm: r1(sigma), blobs: blobs.length, riserHalfWidthMm: r1(wr), stepHeightBoldMm: r1(hs), flow: r1(flow), rise: r1(rise) },
    ampMm: A,
    fill(g, out) {
      const n = g.nx * g.ny
      const val = new Float32Array(n)
      const gm = new Float32Array(n)
      const sample = new Float64Array(n)
      let ns = 0
      forEachTileNode(g, cx, (k, x, y) => {
        let v = 0
        let dx = 0
        let dy = 0
        for (const b of blobs) {
          const px = x - b.x, py = y - b.y
          const u = b.c * px + b.s * py
          const w = -b.s * px + b.c * py
          const q = u * u * b.ia + w * w * b.ib
          if (q > 30) continue
          const e = b.a * Math.exp(-0.5 * q)
          v += e
          const du = -u * b.ia * e
          const dw = -w * b.ib * e
          dx += du * b.c - dw * b.s
          dy += du * b.s + dw * b.c
        }
        if (!cx.borderMm) {
          v += 1
          for (const [ax, ay] of axes) {
            const t = ax * x + ay * y
            const weight = 1 - t * t
            dx = weight * dx - 2 * t * ax * v
            dy = weight * dy - 2 * t * ay * v
            v *= weight
          }
        }
        val[k] = v
        gm[k] = Math.max(1e-9, hypot2(dx, dy))
        if (g.dIn[k] > cx.borderMm && (k & 1) === 0) sample[ns++] = v
      })
      // Thresholds at equal-area quantiles: every plateau gets a fair share of the tile, none a thin sliver.
      const sorted = sample.subarray(0, ns).sort()
      const T: number[] = []
      for (let L = 1; L < N; L++) T.push(ns ? sorted[Math.min(ns - 1, Math.floor((L / N) * ns))] : L)
      forEachNode(g, (k) => {
        const v = val[k]
        let L = 0
        while (L < N - 1 && v >= T[L]) L++
        const dBelow = L > 0 ? (v - T[L - 1]) / gm[k] : Infinity
        const dAbove = L < N - 1 ? (T[L] - v) / gm[k] : Infinity
        let level: number
        if (dBelow <= dAbove) level = L - 1 + wallProfile(-dBelow, hs, kT, rcT)
        else level = L + wallProfile(dAbove, hs, kT, rcT)
        out[k] = (level + 1) / N
      })
    },
  }
}

/**
 * Version 4 terraces: contour steps cut from one smooth hill field. Scale zooms the hills about the centre of
 * the tile, Flow bends their outlines, Rise lets a central mound give way to scattered hills, and a new step
 * grows out of the summits as Steps goes up.
 */
function contourTerrace(ct: Record<string, number>, cx: Ctx): Resolved {
  const N = lerp(2, 5, ct.steps)
  const levels = Math.ceil(N - 1e-6)
  const zoom = lerp(0.8, 1.9, ct.scale)
  const zx = cx.zoneHalfX, zy = cx.zoneHalfY
  const short = Math.min(zx, zy)
  const rise = lerp(0.3, 1, ct.rise)
  // One hill per cell of a loose lattice that reaches past the tile, so zooming brings hills in from outside.
  const cell = 150 * Math.pow(Math.max(1, short / 138), 0.7)
  const rnd = mulberry32(cx.seed * 977 + 31)
  const ox = rnd() - 0.5, oy = rnd() - 0.5
  const ni = Math.ceil((cx.bbW / 2 + 70) * 1.9 / cell) + 2, nj = Math.ceil((cx.bbH / 2 + 70) * 1.9 / cell) + 2
  const hills: number[] = []
  for (let j = -nj; j <= nj; j++) for (let i = -ni; i <= ni; i++) {
    const hx = (i + ox + 0.7 * (hash2i(i, j, cx.seed) - 0.5)) * cell / zoom, hy = (j + oy + 0.7 * (hash2i(i, j, cx.seed + 101) - 0.5)) * cell / zoom
    const s = 0.42 * cell * (0.8 + 0.5 * hash2i(i, j, cx.seed + 202)) / zoom
    if (Math.abs(hx) < cx.bbW / 2 + 70 + 3 * s && Math.abs(hy) < cx.bbH / 2 + 70 + 3 * s)
      hills.push(hx, hy, 1 / (2 * s * s), 0.3 + 0.9 * hash2i(i, j, cx.seed + 303))
  }
  const bend = 75 * ct.flow
  const bendX = makeSoftField(cx.seed + 11, 210, 2), bendY = makeSoftField(cx.seed + 23, 210, 2)
  const mound = 1 / (2 * (0.62 * short) ** 2)
  const A = Math.min(MOULD.maxDepthMm, N * 8)
  const rcT = filletRadius(cx.soft)
  const hs = A / N
  const kT = Math.min(1, Math.sqrt(hs / rcT))
  return {
    params: { family: 'terrace', steps: r1(N), hillSpacingMm: r1(cell / zoom), bendMm: r1(bend), rise: r1(rise), stepHeightBoldMm: r1(hs) },
    ampMm: A,
    fill(g, out) {
      const n = g.nx * g.ny
      const val = new Float32Array(n)
      const sample = new Float64Array(n)
      let ns = 0
      forEachTileNode(g, cx, (k, x0, y0) => {
        const x = x0 + bend * bendX(x0, y0), y = y0 + bend * bendY(x0, y0)
        let v = 0
        for (let t = 0; t < hills.length; t += 4) {
          const dx = x - hills[t], dy = y - hills[t + 1]
          const q = (dx * dx + dy * dy) * hills[t + 2]
          if (q < 5) v += hills[t + 3] * Math.exp(-q)
        }
        v = rise * v + 1.5 * (1 - rise) * Math.exp(-(x * x + y * y) * mound)
        if (!cx.borderMm) {
          // Level on every joint, so the terraces close within the tile.
          v += 0.2
          if (cx.hex) v *= (1 - (2 * y0 / cx.W) ** 6) * (1 - ((SQRT3 * x0 + y0) / cx.W) ** 6) * (1 - ((SQRT3 * x0 - y0) / cx.W) ** 6)
          else v *= (1 - (x0 / zx) ** 6) * (1 - (y0 / zy) ** 6)
        }
        val[k] = v
        if (g.dIn[k] > cx.borderMm && (k & 1) === 0) sample[ns++] = v
      })
      const sorted = sample.subarray(0, ns).sort()
      const T: number[] = []
      for (let L = 1; L < levels; L++) T.push(ns ? sorted[Math.min(ns - 1, Math.floor((L / N) * ns))] : L)
      for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
        const k = j * g.nx + i
        if (!g.live[k]) continue
        const l = i > 0 && g.live[k - 1] ? k - 1 : k, r = i < g.nx - 1 && g.live[k + 1] ? k + 1 : k
        const d = j > 0 && g.live[k - g.nx] ? k - g.nx : k, u = j < g.ny - 1 && g.live[k + g.nx] ? k + g.nx : k
        const gm = Math.max(1e-6, hypot2((val[r] - val[l]) / Math.max(1, r - l), (val[u] - val[d]) / Math.max(1, (u - d) / g.nx)) / g.c)
        let height = 1
        for (let L = 0; L < levels - 1; L++) {
          const part = Math.min(1, N - 1 - L)
          height += part * wallProfile((T[L] - val[k]) / gm, hs, kT, rcT)
        }
        out[k] = height / N
      }
    },
  }
}

function cellProfiles(ct: Record<string, number>, cx: Ctx, zoneAt: (x: number, y: number) => number, net: boolean): Resolved {
  const size = net ? ct.cellSize : ct.size
  const cols = Math.max(1, Math.round(cx.spanX / 155))
  const pairs = Math.max(1, Math.round(cx.spanY / (155 * SQRT3)))
  const large = { cols, rows: 2 * pairs }
  if (cx.borderMm) {
    // Anchor the approved large lattice at the origin. As pitch contracts,
    // new sites enter from outside the tile, without reseeding the interior.
    const pitch = Math.min(cx.spanX / cols, cx.spanY / pairs)
    const scale = 1 / lerp(Math.max(1.35, pitch / 65), 1, size)
    return resolveCell(ct, cx, zoneAt, net, { ...large, scale })
  }
  return resolveCell(ct, cx, zoneAt, net, { ...rung(cellGrids(cx), size), scale: 1 })
}

/** Distance to the bisectors of the nearest site, with a soft minimum at junctions.
 * Wrapping site indices repeats the same neighbours across both tile seams. */
function resolveCell(ct: Record<string, number>, cx: Ctx, zoneAt: (x: number, y: number) => number, voronoi = false, grid?: GridCount & { scale: number }): Resolved {
  const periodic = voronoi || !cx.borderMm
  const order = voronoi ? ct.irregularity : ct.order
  const target = lerp(65, 155, voronoi ? ct.cellSize : ct.size)
  const cols = grid?.cols ?? Math.max(1, Math.round(cx.spanX / target))
  const rows = grid?.rows ?? Math.max(2, 2 * Math.round(cx.spanY / (target * SQRT3)))
  const gap = periodic ? 0 : lerp(22, 36, ct.gap)
  const p = grid ? cx.spanX / cols * grid.scale : periodic ? cx.spanX / cols : Math.max(gap + 2.2 * FEAT, lerp(50, 125, ct.size))
  const rowH = grid && cx.hex && cx.borderMm && !voronoi ? (p * SQRT3) / 2 : grid ? cx.spanY / rows * grid.scale : periodic ? cx.spanY / rows : (p * SQRT3) / 2
  const pitch = Math.min(p, hypot2(p / 2, rowH), 2 * rowH)
  const upper = clamp(pitch * 0.46, grid ? 26 : 0, 42)
  const gw = grid || periodic ? lerp(20, upper, voronoi ? ct.ridgeWidth : ct.gap) : gap
  // Keep the default and maximum offsets at the large end. At smaller sizes
  // preserve a larger share of the offset through the lower half of the dial.
  const large = grid && cx.borderMm ? grid.scale : 0
  const irregularity = order + order * (1 - order) * lerp(0.55, 0.78 - order, large)
  const jit = grid ? irregularity * 0.62 : periodic
    ? order * clamp(1 - (gw + FEAT * 1.6) / pitch, 0, 0.62)
    : Math.min(lerp(0, 0.62, ct.order), Math.max(0, 1 - (gw + 1.6 * FEAT) / p))
  const crown = voronoi ? 0 : ct.crown
  const dish = grid ? 0.9 : 0.4
  // The dome draws in towards Domed, which ends as a clear bead; the default is unchanged.
  const domeWidth = (0.42 - (voronoi ? 0 : 0.16 * (ct.crown - 0.55))) * pitch
  const domeR2 = domeWidth * domeWidth
  // Pebbles that would only show a sliver inside the frame shrink away.
  const whole = (x: number, y: number) => grid && !voronoi && cx.borderMm ? clamp((sstep((zoneAt(x, y) + (pitch - gw) / 2 - 26) / 22) - 0.25) / 0.75, 0, 1) : 1
  const rc = filletRadius(cx.soft)
  const { A, k: slope } = grid ? smoothAmplitude(gw, rc) : pickAmplitude(Math.min(gw, pitch * (1 - jit) - gw), rc)
  const seed = cx.seed
  const site = (i: number, j: number): [number, number, number] => {
    const off = j & 1 ? p / 2 : 0
    if (periodic || grid) {
      const col = (i % cols + cols) % cols, row = (j % rows + rows) % rows
      const independent = grid && cx.borderMm ? clamp((1 - grid.scale) * 3, 0, 1) : 0
      const angle = 2 * Math.PI * hash2i(col, row, seed)
      const r = 0.5 * pitch * jit * Math.sqrt(hash2i(col, row, seed + 101))
      let sx = r * Math.cos(angle), sy = r * Math.sin(angle)
      if (independent && (col !== i || row !== j)) {
        const a = 2 * Math.PI * hash2i(i, j, seed)
        const radius = 0.5 * pitch * jit * Math.sqrt(hash2i(i, j, seed + 101))
        sx = lerp(sx, radius * Math.cos(a), independent)
        sy = lerp(sy, radius * Math.sin(a), independent)
      }
      sx = i * p + off + sx
      sy = j * rowH + sy
      return [sx, sy, whole(sx, sy)]
    }
    const sx = i * p + off + jit * p * (hash2i(i, j, seed) - 0.5)
    const sy = j * rowH + jit * p * (hash2i(i, j, seed + 101) - 0.5)
    const amp = 1 - 0.16 * ct.order * hash2i(i, j, seed + 202)
    return [sx, sy, zoneAt(sx, sy) < 0.22 * p ? 0 : amp]
  }
  const ks = Math.max(4, (voronoi ? 0.055 : lerp(0.06, 0.1, order)) * pitch)
  return {
    params: voronoi
      ? { family: 'voronoi', cols, rows, pitchMm: r1(p), rowMm: r1(rowH), jitter: r1(jit), ridgeWidthMm: r1(gw) }
      : { family: 'cell', pitchMm: r1(p), jitter: r1(jit), seamWidthAtHalfHeightMm: r1(gw), crown: r1(crown), wallSlopeDeg: r1((Math.atan(slope) * 180) / Math.PI) },
    ampMm: A,
    fill(g, out) {
      // Site table over the grid, so each node only reads numbers.
      const j0 = Math.floor(g.y0 / rowH) - 3
      const j1 = Math.ceil((g.y0 + (g.ny - 1) * g.c) / rowH) + 3
      const i0 = Math.floor(g.x0 / p) - 3
      const i1 = Math.ceil((g.x0 + (g.nx - 1) * g.c) / p) + 3
      const tw = i1 - i0 + 1
      const th = j1 - j0 + 1
      const SX = new Float64Array(tw * th)
      const SY = new Float64Array(tw * th)
      const AM = new Float64Array(tw * th)
      for (let j = 0; j < th; j++)
        for (let i = 0; i < tw; i++) {
          const st = site(i + i0, j + j0)
          SX[j * tw + i] = st[0]
          SY[j * tw + i] = st[1]
          AM[j * tw + i] = st[2]
        }
      // Distances between sites, once per pair (the same expression the per-node loop used, so the same bits).
      const nS = tw * th
      const LL = new Float64Array(nS * nS)
      for (let a = 0; a < nS; a++)
        for (let q = 0; q < nS; q++) {
          const sx = SX[q] - SX[a]
          const sy = SY[q] - SY[a]
          LL[a * nS + q] = Math.sqrt(sx * sx + sy * sy)
        }
      const cid = new Int32Array(25)
      const eds = new Float64Array(25)
      const dsq = new Float64Array(25)
      let nC = 0
      // The candidate sites only change when the node moves into another row band or column: kept between nodes.
      let keyJ = NaN
      let keyE = NaN
      let keyO = NaN
      for (let jg = 0; jg < g.ny; jg++) {
        const y = g.y0 + jg * g.c
        const jr = Math.round(y / rowH)
        for (let ig = 0; ig < g.nx; ig++) {
          const k = jg * g.nx + ig
          if (!g.live[k]) continue
          const x = g.x0 + ig * g.c
          if (!periodic && g.dIn[k] < cx.borderMm - 2) {
            out[k] = 0
            continue
          }
          const icE = Math.round(x / p)
          const icO = Math.round((x - p / 2) / p)
          if (jr !== keyJ || icE !== keyE || icO !== keyO) {
            keyJ = jr
            keyE = icE
            keyO = icO
            nC = 0
            for (let j = jr - 2; j <= jr + 2; j++) {
              const ic = ((j % 2) + 2) % 2 === 1 ? icO : icE
              for (let i = ic - 2; i <= ic + 2; i++) {
                const ti = i - i0
                const tj = j - j0
                if (ti >= 0 && tj >= 0 && ti < tw && tj < th) cid[nC++] = tj * tw + ti
              }
            }
          }
          let b1 = cid[0]
          let d1 = Infinity
          for (let t = 0; t < nC; t++) {
            const dx = x - SX[cid[t]]
            const dy = y - SY[cid[t]]
            const d = dx * dx + dy * dy
            dsq[t] = d
            if (d < d1) {
              d1 = d
              b1 = cid[t]
            }
          }
          if (AM[b1] === 0) {
            out[k] = 0
            continue
          }
          const row = b1 * nS
          let e = Infinity
          for (let t = 0; t < nC; t++) {
            const q = cid[t]
            if (q === b1) continue
            const l = LL[row + q]
            if (l < 1e-6) {
              eds[t] = Infinity
              continue
            }
            const ed = (dsq[t] - d1) / (2 * l)
            eds[t] = ed
            if (ed < e) e = ed
          }
          let sum = 0
          for (let t = 0; t < nC; t++) {
            if (cid[t] === b1) continue
            const z = (eds[t] - e) / ks
            if (z < 8) sum += z === 0 ? 1 : Math.exp(-z)
          }
          e -= ks * Math.log(Math.max(1, sum))
          const shown = AM[b1]
          const pad = wallProfile(gw / 2 - e + (grid && !voronoi ? (1 - shown) * 30 : 0), A, slope, rc)
          const dome = grid ? Math.exp(-d1 / domeR2) : clamp(1 - d1 / (0.58 * p * 0.58 * p), 0, 1)
          out[k] = voronoi ? 1 - pad : pad * (grid ? Math.min(1, 2 * shown) : shown) * (1 - dish * crown + dish * crown * dome)
        }
      }
    },
  }
}

function sdRoundRect(px: number, py: number, hw: number, hh: number, r: number): number {
  const qx = Math.abs(px) - hw + r
  const qy = Math.abs(py) - hh + r
  return hypot2(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}
/** Pointy-top hexagon (flat sides left and right) of apothem a, signed distance. */
function sdHexPointy(px: number, py: number, a: number): number {
  const kx = -0.8660254037844386
  const ky = 0.5
  const kz = 0.5773502691896258
  let x = Math.abs(py)
  let y = Math.abs(px)
  const d = 2 * Math.min(kx * x + ky * y, 0)
  x -= d * kx
  y -= d * ky
  x -= clamp(x, -kz * a, kz * a)
  y -= a
  return hypot2(x, y) * Math.sign(y)
}

function resolveCoffer(ct: Record<string, number>, cx: Ctx, zoneAt: (x: number, y: number) => number): Resolved {
  // Frames start at 24 mm so the pockets are always at least about 12 mm deep at Bold.
  const rw = lerp(24, 44, ct.ribs)
  // Pockets stay at least one and a half frames wide, so they never read as deep holes in a heavy frame.
  const pocketMin = Math.max(2 * FEAT, 1.5 * rw)
  const pitchDes = lerp(170, 70, ct.pockets)
  const hexLayout = ct.layout >= 0.5
  const rcC = filletRadius(cx.soft)
  // Walls at about 45 degrees catch light on every side, so the pockets read as recessed with flat floors.
  const pick = pickAmplitude(rw, rcC, MOULD.maxDepthMm, 1.0)
  let A = pick.A
  let slope = pick.k
  if (!cx.borderMm) {
    const cols = Math.max(1, Math.min(Math.floor(cx.bbW / (rw + pocketMin)), Math.round(cx.bbW / pitchDes)))
    const rows = Math.max(1, Math.min(Math.floor(cx.bbH / (rw + pocketMin)), Math.round(cx.bbH / pitchDes)))
    const w = cx.bbW / cols, h = cx.bbH / rows
    const ap = (Math.min(w, h) - rw) / 2
    const rc = lerp(MOULD.edgeRadiusMm, ap, ct.corners)
    return {
      params: { family: 'coffer', layout: hexLayout ? 'hex' : 'square', cols, rows, ribWidthAtHalfHeightMm: r1(rw) },
      ampMm: Math.min(A, 0.5 * ap),
      fill(g, out) {
        forEachTileNode(g, cx, (k, x, y) => {
          const px = wrap(gridX(cx, x, y) + (cols % 2 ? 0 : w / 2), w)
          const py = wrap(y + (rows % 2 ? 0 : h / 2), h)
          const d = hexLayout ? sdHexPointy(px, py, ap - rc) - rc : sdRoundRect(px, py, (w - rw) / 2, (h - rw) / 2, rc)
          out[k] = wallProfile(-d, A, slope, rcC)
        })
      },
    }
  }
  const run = A / slope
  // Each pocket's half-depth outline stays this far inside the relief zone, leaving a frame as wide as a rib.
  const zInset = envelopeInv(A / 2) + rw
  const minR = MOULD.minRadiusMm + run / 2 + 1.5
  const availW = 2 * (cx.zoneHalfX - zInset)
  const availH = 2 * (cx.zoneHalfY - zInset)
  type Pocket = { x: number; y: number }
  const pockets: Pocket[] = []
  let pw = 0
  let ph = 0
  let ap = 0
  let rc = 0
  let pitchX = 0
  let pitchY = 0
  let sdPocket: (x: number, y: number) => number
  let fits: (px: number, py: number) => boolean
  const rowsOf = (count: number, pitch: number) => Array.from({ length: count }, (_, j) => (j - (count - 1) / 2) * pitch)
  if (!hexLayout) {
    let nX = Math.max(1, Math.round((availW + rw) / pitchDes))
    let nY = Math.max(1, Math.round((availH + rw) / pitchDes))
    while (nX > 1 && (availW + rw) / nX - rw < pocketMin) nX--
    while (nY > 1 && (availH + rw) / nY - rw < pocketMin) nY--
    pitchX = (availW + rw) / nX
    pitchY = (availH + rw) / nY
    pw = pitchX - rw
    ph = pitchY - rw
    rc = lerp(minR, Math.max(minR, 0.5 * Math.min(pw, ph)), ct.corners)
    const cr = rc * (1 - Math.SQRT1_2)
    sdPocket = (x, y) => sdRoundRect(x, y, pw / 2, ph / 2, rc)
    fits = (px, py) => {
      for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        if (zoneAt(px + sx * (pw / 2 - cr), py + sy * (ph / 2 - cr)) < zInset - 0.5) return false
        if (zoneAt(px + sx * (pw / 2), py) < zInset - 0.5 || zoneAt(px, py + sy * (ph / 2)) < zInset - 0.5) return false
      }
      return true
    }
    if (pw >= 2 * FEAT && ph >= 2 * FEAT) {
      // Same parity in every row keeps the columns aligned; rows narrow toward hexagon corners.
      for (const y of rowsOf(nY, pitchY)) {
        for (let m = nX; m >= 1; m -= 2) {
          const xs = rowsOf(m, pitchX)
          if (xs.every((x) => fits(x, y))) {
            for (const x of xs) pockets.push({ x, y })
            break
          }
        }
      }
    }
  } else {
    let m0 = Math.max(1, Math.round((availW + rw) / pitchDes))
    while (m0 > 1 && (availW + rw) / m0 - rw < pocketMin) m0--
    pitchX = (availW + rw) / m0
    ap = (pitchX - rw) / 2
    const circ = (ap * 2) / SQRT3
    pitchY = (pitchX * SQRT3) / 2
    rc = lerp(minR, Math.max(minR, ap * 0.9), ct.corners)
    const cornerDist = circ - (rc / Math.cos(Math.PI / 6) - rc)
    sdPocket = (x, y) => sdHexPointy(x, y, ap - rc) - rc
    fits = (px, py) => {
      for (let t = 0; t < 6; t++) {
        const th = Math.PI / 2 + (t * Math.PI) / 3
        if (zoneAt(px + cornerDist * Math.cos(th), py + cornerDist * Math.sin(th)) < zInset - 0.5) return false
        const te = th + Math.PI / 6
        if (zoneAt(px + ap * Math.cos(te), py + ap * Math.sin(te)) < zInset - 0.5) return false
      }
      return true
    }
    const nR = Math.max(1, Math.floor((availH - 2 * circ) / pitchY + 1e-9) + 1)
    const jMid = Math.floor((nR - 1) / 2)
    if (2 * ap >= 2 * FEAT) {
      rowsOf(nR, pitchY).forEach((y, j) => {
        const parity = (m0 + Math.abs(j - jMid)) % 2
        for (let m = m0; m >= 1; m--) {
          if (m % 2 !== parity) continue
          const xs = rowsOf(m, pitchX)
          if (xs.every((x) => fits(x, y))) {
            for (const x of xs) pockets.push({ x, y })
            break
          }
        }
      })
    }
  }
  if (pockets.length) {
    const pocketW = hexLayout ? 2 * ap : Math.min(pw, ph)
    A = Math.min(A, pickAmplitude(Math.min(pocketW, rw), rcC, MOULD.maxDepthMm, 1.0).A)
    // Pockets never deeper than a quarter of their width, so small pockets in a heavy frame stay shallow dishes.
    A = Math.min(A, 0.25 * pocketW)
  }
  slope = Math.min(slope, Math.sqrt(A / rcC))
  // Bucket pockets for fast lookup.
  const B = Math.max(pitchX, pitchY, 1)
  const bi0 = Math.floor(-cx.bbW / 2 / B) - 2
  const bj0 = Math.floor(-cx.bbH / 2 / B) - 2
  const bw = Math.ceil(cx.bbW / B) + 5
  const bh = Math.ceil(cx.bbH / B) + 5
  const buckets: (Pocket[] | null)[] = new Array(bw * bh).fill(null)
  for (const pk of pockets) {
    const ii = Math.floor(pk.x / B) - bi0
    const jj = Math.floor(pk.y / B) - bj0
    if (ii < 0 || jj < 0 || ii >= bw || jj >= bh) continue
    const key = jj * bw + ii
    const arr = buckets[key]
    if (arr) arr.push(pk)
    else buckets[key] = [pk]
  }
  const lookup = (x: number, y: number) => {
    const bi = Math.floor(x / B)
    const bj = Math.floor(y / B)
    let best = Infinity
    for (let j = bj - 1; j <= bj + 1; j++)
      for (let i = bi - 1; i <= bi + 1; i++) {
        const ii = i - bi0
        const jj = j - bj0
        if (ii < 0 || jj < 0 || ii >= bw || jj >= bh) continue
        const arr = buckets[jj * bw + ii]
        if (!arr) continue
        for (const pk of arr) best = Math.min(best, sdPocket(x - pk.x, y - pk.y))
      }
    return best
  }
  return {
    params: {
      family: 'coffer',
      layout: hexLayout ? 'hex' : 'square',
      pockets: pockets.length,
      pocketWidthAtHalfDepthMm: hexLayout ? r1(2 * ap) : `${r1(pw)} x ${r1(ph)}`,
      ribWidthAtHalfHeightMm: r1(rw),
      pocketCornerRadiusMm: r1(rc),
      wallSlopeDeg: r1((Math.atan(slope) * 180) / Math.PI),
      pitchMm: hexLayout ? r1(pitchX) : `${r1(pitchX)} x ${r1(pitchY)}`,
    },
    ampMm: A,
    fill(g, out) {
      forEachNode(g, (k, x, y) => {
        const sp = lookup(x, y)
        out[k] = sp === Infinity ? 1 : wallProfile(-sp, A, slope, rcC)
      })
    },
  }
}

/** Smallest and largest arc radius, in mm. */
const ARC_R_MIN = 42
const ARC_R_MAX = 150

/** Greatest common divisor of two lengths on a 0.5 mm grid. */
function gcdMm(a: number, b: number): number {
  let x = Math.round(a * 2)
  let y = Math.round(b * 2)
  while (y) [x, y] = [y, x % y]
  return x / 2
}

/**
 * Arc: overlapping circular scales. Circles of radius r sit in rows r apart, every other row shifted by r,
 * and each row is laid over the row below, so every scale shows its lower rim. Each scale is level where
 * it is exposed and dips to a flat floor where it tucks under the scales above (contours concentric with
 * their rims); at its own exposed rim it steps down to that floor with drawn fillets. The step is full
 * height mid-arc and fades out toward the tips, which gives the crescent shadow of fish scales.
 */
function resolveArc(ct: Record<string, number>, cx: Ctx): Resolved {
  // Line is capped: past this the arcs turn into chains of ridges running across the tile.
  const ridge = Math.min(ct.ridge, 0.7)
  // Arcs run on from tile to tile when the radius divides half the tile (G / k). Each such radius from
  // ARC_R_MIN to ARC_R_MAX gets an equal share of the slider, smallest on the left, so every step is
  // reachable even on sizes with only two or three of them. Sizes with none use a free radius instead,
  // capped where free arcs would turn into chains of ridges.
  const G = cx.hex ? cx.W / 2 : gcdMm(cx.W / 2, cx.H / 2)
  const radii: number[] = []
  for (let k = 1; k < 200; k++) {
    const rr = G / k
    if (rr < ARC_R_MIN) break
    if (rr <= ARC_R_MAX + 1e-6) radii.unshift(rr)
  }
  const runsOn = radii.length > 0
  const r = runsOn
    ? radii[Math.min(radii.length - 1, Math.floor(clamp(ct.scale, 0, 1) * radii.length))]
    : lerp(46, 120, Math.min(ct.scale, 0.8))
  const rc = filletRadius(cx.soft)
  // Line: a fine line is the steepest step the fillets allow, a bold one a broad step.
  // Hollow: Flat scales have a level face; Scooped scales are dished in the middle of their exposed face.
  // Depth, step slope and dip length are solved together. The step must reach its slope between its fillets,
  // the dip's own curvature must stay gentler than the fillets, and the scale must level out by 0.8 r from
  // the overlap. The narrowest part is the low band where a scale tucks under, at half height: half the
  // step, its lower fillet, a little spare floor and the lower half of the dip.
  const spare = 3
  const budget = 0.85 * r
  let A = 3
  let k = 1
  let Lr = 20
  let u0 = 0
  for (let a = MOULD.maxDepthMm; a >= 3; a -= 0.25) {
    // Fine: the steepest step the fillets allow. Bold: a broad step at 0.6 of that slope.
    const kk = 0.95 * Math.sqrt(a / rc) * lerp(1, 0.6, ridge / 0.7)
    const uu = a / kk + (kk * rc) / 2 + spare
    const lrMin = 2.1 * Math.sqrt(a * rc)
    const lrMax = budget - uu
    if (lrMax < lrMin) continue
    const lr = lerp(lrMin, lrMax, 0.3)
    if (a > ((kk * rc) / 2 + spare + lr / 2) / (1 / (RATIO * 0.95) - 1 / (2 * kk))) continue
    A = a
    k = kk
    Lr = lr
    u0 = uu
    break
  }
  if (u0 === 0) {
    k = 0.95 * Math.sqrt(A / rc)
    u0 = A / k + (k * rc) / 2 + spare
    Lr = Math.max(8, budget - u0)
  } else if (ct.scoop > 0) {
    // Scooped trades a little depth for a longer, gentler dip across the scale's face.
    A *= lerp(1, 0.75, ct.scoop)
    k = 0.95 * Math.sqrt(A / rc) * lerp(1, 0.6, ridge / 0.7)
    u0 = A / k + (k * rc) / 2 + spare
    Lr = lerp(Lr, Math.max(Lr, budget - u0), ct.scoop)
  }
  const stepRun = u0 - spare
  const fl = (k * rc) / 2
  // The dip is a wall profile too: straight slope between two fillets of the design radius, as gentle as its length allows.
  const kd = Math.max(1e-3, (Lr - Math.sqrt(Math.max(0, Lr * Lr - 4 * A * rc))) / (2 * rc))
  const dipMid = u0 + Lr / 2
  // Where a scale thins to a horn it fades to the floor before its sliver could get narrower than the limit.
  const hornLo = u0 + 6
  const hornW = 22
  const dishDepth = 0.55 * ct.scoop
  const dishW = Math.max(20, 0.3 * r)
  const faceStart = u0 + Lr
  const sg = ct.facing >= 0.5 ? 1 : -1
  /** Unit step across a rim, w = distance outside the rim (negative inside): 1 well inside, 0 past the foot. */
  const step = (w: number) => wallProfile(w - A / (2 * k), A, k, rc)
  return {
    params: {
      family: 'arc',
      radiusMm: r1(r),
      dipLengthMm: r1(Lr),
      stepSlopeDeg: r1((Math.atan(k) * 180) / Math.PI),
      stepRunMm: r1(stepRun),
      dishDepthFraction: Math.round(dishDepth * 100) / 100,
      facing: sg > 0 ? 'hanging' : 'rising',
      runsOn: !cx.borderMm ? 'both ways' : runsOn ? (cx.hex ? 'vertically' : 'both ways') : 'no',
    },
    ampMm: A,
    fill(g, out) {
      const r2 = 2 * r
      // Distances to the rims above are merged by a soft minimum, so the dip has no creases between them.
      const KU = 6
      const dd = new Float64Array(8)
      /** A scale's face before its own rim step: level where exposed, dipping to the floor toward the scales above. */
      const face = (px: number, py: number, row: number, eOwn: number) => {
        let um = Infinity
        let n = 0
        for (let j = row + 1; j <= row + 2; j++) {
          const off = ((j % 2) + 2) % 2 === 1 ? r : 0
          const i0 = Math.round((px - off) / r2)
          for (let i = i0 - 1; i <= i0 + 1; i++) {
            const d = hypot2(px - (i * r2 + off), py - j * r) - r
            dd[n++] = d
            if (d < um) um = d
          }
        }
        let sum = 0
        // The nearest rim adds exp(0) = 1 exactly; only the others need the exponential.
        for (let t = 0; t < n; t++) sum += dd[t] === um ? 1 : Math.exp(-(dd[t] - um) / KU)
        const u = um - KU * Math.log(sum)
        // Where a scale thins to a horn (tucked edge and exposed rim close together) it fades to the floor.
        const v = wallProfile(dipMid - u, A, kd, rc) * sstep((u + eOwn - hornLo) / hornW)
        if (dishDepth <= 0 || eOwn <= 0) return v
        // Distance into the level face, from the dip on one side and the rim step on the other.
        const a1 = u - faceStart
        const a2 = eOwn - 2 * fl
        const am = Math.min(a1, a2)
        const pIn = am - KU * Math.log(Math.exp(-(a1 - am) / KU) + Math.exp(-(a2 - am) / KU))
        return v * (1 - dishDepth * sstep(pIn / dishW))
      }
      const scale = (span: number) => cx.borderMm ? 1 : Math.max(1, Math.round(span / r2)) * r2 / span
      const scaleX = scale(cx.spanX), scaleY = scale(cx.spanY)
      forEachNode(g, (k2, X, Y) => {
        const x = X * scaleX, y = sg * Y * scaleY
        const jb = Math.floor(y / r)
        let jv = 0
        let found = false
        let eIn = 0
        for (let j = jb + 1; j >= jb - 1 && !found; j--) {
          const off = ((j % 2) + 2) % 2 === 1 ? r : 0
          const i0 = Math.round((x - off) / r2)
          for (let i = i0 - 1; i <= i0 + 1; i++) {
            const dx = x - (i * r2 + off)
            const dy = y - j * r
            if (dx * dx + dy * dy < r * r) {
              found = true
              jv = j
              eIn = r - Math.sqrt(dx * dx + dy * dy)
              break
            }
          }
        }
        if (!found) {
          out[k2] = 1
          return
        }
        let v = face(x, y, jv, eIn) * step(-eIn)
        // Steps falling from the rims of the scales laid over this one, each from the height of its own rim.
        for (let j = jv + 1; j <= jv + 2; j++) {
          const off = ((j % 2) + 2) % 2 === 1 ? r : 0
          const i0 = Math.round((x - off) / r2)
          for (let i = i0 - 1; i <= i0 + 1; i++) {
            const cxc = i * r2 + off
            const cyc = j * r
            const d = hypot2(x - cxc, y - cyc)
            const w = d - r
            if (w >= stepRun || d < 1e-9) continue
            const top = face(cxc + ((x - cxc) * r) / d, cyc + ((y - cyc) * r) / d, j, 0)
            const sk = top * step(Math.max(0, w))
            if (sk > v) v = sk
          }
        }
        out[k2] = v
      })
    },
  }
}

/**
 * Version 4 arcs: the scales of resolveArc drawn by their rims. Every visible rim is a rounded arc of even
 * width; Hollow takes the face behind it from a level floor to a bowl. The rows run up, across or down.
 */
function scaleArcs(ct: Record<string, number>, cx: Ctx): Resolved {
  const n = rung(arcCounts(cx), ct.scale)
  const facing = rung([0, 0.5, 1], ct.facing)
  const across = facing === 0.5
  // Within a frame the outer scales end on the frame, not under it.
  const inset = cx.hex ? 0 : 2 * cx.borderMm
  const wide = cx.spanX - inset, tall = cx.spanY - inset
  const spanX = across ? tall : wide, spanY = across ? wide : tall
  const r0 = Math.min(wide, tall) / (2 * n)
  // Whole scales between the joints in both directions: rx and ry are half a scale wide and one row high.
  const r = spanX / (2 * Math.max(1, Math.round(spanX / (2 * r0))))
  const row = spanY / (2 * Math.max(1, Math.round(spanY / (2 * r0))))
  const width = lerp(FEAT, clamp(0.42 * r, FEAT + 4, 44), ct.ridge)
  const rc = filletRadius(cx.soft)
  const { A, k: slope } = smoothAmplitude(width, rc)
  const flip = facing === 1 ? 1 : -1
  const stretch = r / row
  const bowl = 0.5 * r - width / 4
  return {
    params: { family: 'arc', radiusMm: r1(r), rowMm: r1(row), lineWidthMm: r1(width), hollow: r1(ct.scoop), facing: across ? 'sideways' : flip > 0 ? 'hanging' : 'rising' },
    ampMm: lerp(A, Math.max(A, Math.min(MOULD.maxDepthMm, 0.24 * r)), ct.scoop),
    fill(g, out) {
      const K = 5
      const near = new Float64Array(12)
      forEachNode(g, (k, gx, gy) => {
        const x = across ? gy : gx, y = flip * (across ? gx : gy) * stretch
        const jb = Math.floor(y / r)
        let e = Infinity
        let m = 0
        // From the topmost row down: rims count until a scale covers this point.
        for (let j = jb + 2, found = false; j >= jb - 1 && !found; j--) {
          const off = j & 1 ? r : 0
          const i0 = Math.round((x - off) / (2 * r))
          for (let i = i0 - 1; i <= i0 + 1; i++) {
            const d = hypot2(x - (i * 2 * r + off), y - j * r) - r
            if (d <= 0) found = true
            const a = Math.abs(d)
            near[m++] = a
            if (a < e) e = a
          }
        }
        let sum = 0
        for (let t = 0; t < m; t++) if (near[t] < e + 40) sum += Math.exp((e - near[t]) / K)
        e = Math.max(0, e - K * Math.log(sum))
        const line = wallProfile(e - width / 2, A, slope, rc)
        const t = clamp(1 - (e - width / 4) / bowl, 0, 1)
        out[k] = lerp(line, t * t, ct.scoop)
      })
    },
  }
}

/** Two tangent elbows in each module. All four ports are centred on the
 * edges and straight at the join, including on non-square modules. */
function resolveQuarter(ct: Record<string, number>, cx: Ctx, grid?: GridCount): Resolved {
  const moduleMm = lerp(106, Math.max(180, Math.min(cx.spanX, cx.spanY)), ct.motifSize)
  const cols = grid?.cols ?? Math.max(1, Math.min(Math.floor(cx.spanX / 98), Math.round(cx.spanX / moduleMm)))
  const rows = grid?.rows ?? Math.max(1, Math.min(Math.floor(cx.spanY / 98), Math.round(cx.spanY / moduleMm)))
  const fit = grid ? 1 - 2 * cx.borderMm / cx.W : 1
  const w = cx.spanX * fit / cols, h = (grid && !cx.hex ? cx.spanY - 2 * cx.borderMm : cx.spanY * fit) / rows
  const short = Math.min(w, h)
  const radius = short * (grid ? 0.43 : 0.41)
  // Leave a full valley between the two bends at their closest approach.
  const clearance = 2 * (Math.SQRT2 - 1) * radius
  const width = lerp(FEAT, clamp(clearance - FEAT - (grid ? 4 : 0), grid ? FEAT + 3 : FEAT, 64), ct.bandWidth)
  const rc = filletRadius(cx.soft)
  const { A, k: slope } = (grid ? smoothAmplitude : pickAmplitude)(width, rc)
  const elbow = (x: number, y: number) => {
    const dx = x - (w / 2 - radius), dy = y - (h / 2 - radius)
    if (dx < 0) return Math.abs(y - h / 2)
    if (dy < 0) return Math.abs(x - w / 2)
    return Math.abs(hypot2(dx, dy) - radius)
  }
  return {
    params: { family: 'quarter', cols, rows, radiusMm: r1(radius), bandWidthMm: r1(width), facing: cx.seed & 1 },
    ampMm: A,
    fill(g, out) {
      forEachNode(g, (k, x, y) => {
        const u = x / w + cols / 2, v = y / h + rows / 2
        const i = Math.floor(u), j = Math.floor(v)
        const col = (i % cols + cols) % cols, row = (j % rows + rows) % rows
        const turn = (cx.seed & 1) ^ Number((col || row) && hash2i(col, row, cx.seed >>> 1) < 0.5)
        const px = (u - i) * w, py = (turn ? 1 - (v - j) : v - j) * h
        const d = Math.min(elbow(px, py), elbow(w - px, h - py))
        out[k] = wallProfile(d - width / 2, A, slope, rc)
      })
    },
  }
}

// Solve for the shallowest fillet that fits, without a slope search in discrete steps.
function smoothAmplitude(width: number, rc: number, cap: number = MOULD.maxDepthMm, preferred = 1.3) {
  const A = Math.min(cap, width * 0.5, width * width / (4 * rc))
  const low = (width - Math.sqrt(Math.max(0, width * width - 4 * rc * A))) / (2 * rc)
  return { A, k: clamp(preferred, low, Math.sqrt(A / rc)) }
}

/** Version 4 pockets: whole rows and columns, or a true honeycomb of regular hexagons. */
function cofferPockets(ct: Record<string, number>, cx: Ctx): Resolved {
  const rc = filletRadius(cx.soft)
  if (isHoneycomb(cx, ct.layout)) {
    const { pitch, at } = rung(hexGroups(cx), ct.pockets)
    const rib = lerp(20, Math.min(44, pitch - 36), ct.ribs)
    const ap = (pitch - rib) / 2
    const corner = lerp(MOULD.edgeRadiusMm, ap * 0.92, ct.corners)
    const { A, k: slope } = smoothAmplitude(rib, rc, ap / 2, 1)
    return {
      params: { family: 'coffer', layout: 'hex', pockets: at.length, pitchMm: r1(pitch), pocketWidthAtHalfDepthMm: r1(2 * ap), ribWidthAtHalfHeightMm: r1(rib), pocketCornerRadiusMm: r1(corner) },
      ampMm: A,
      fill(g, out) {
        forEachTileNode(g, cx, (k, x, y) => {
          let near = Infinity
          let px = 0
          let py = 0
          for (const [i, j] of at) {
            const dx = x - i * pitch, dy = y - j * pitch, d = dx * dx + dy * dy
            if (d < near) { near = d; px = dx; py = dy }
          }
          const d = (cx.hex ? sdHexPointy(py, px, ap - corner) : sdHexPointy(px, py, ap - corner)) - corner
          out[k] = wallProfile(-d, A, slope, rc)
        })
      },
    }
  }
  // Keep the grid in place while changing the frame or rounding its pockets.
  const inset = cofferInset(cx)
  const spanX = cx.bbW - 2 * inset, spanY = cx.bbH - 2 * inset
  const { cols, rows } = rung(cofferGrids(cx), ct.pockets)
  const w = spanX / cols, h = spanY / rows
  const short = Math.min(w, h)
  const rib = lerp(20, Math.min(44, short - 36), ct.ribs)
  const ap = (short - rib) / 2
  const corner = lerp(MOULD.edgeRadiusMm, ap * 0.92, ct.corners)
  const { A, k: slope } = smoothAmplitude(rib, rc, ap / 2, 1)
  const axis = (u: number, span: number, count: number, step: number) =>
    u + span / 2 - (clamp(Math.floor((u + span / 2) / step), 0, count - 1) + 0.5) * step
  return {
    params: { family: 'coffer', layout: 'square', cols, rows, ribWidthAtHalfHeightMm: r1(rib), pocketCornerRadiusMm: r1(corner) },
    ampMm: A,
    fill(g, out) {
      forEachTileNode(g, cx, (k, x, y) => {
        const px = axis(x, spanX, cols, w), py = axis(y, spanY, rows, h)
        out[k] = wallProfile(-sdRoundRect(px, py, (w - rib) / 2, (h - rib) / 2, corner), A, slope, rc)
      })
    },
  }
}

/** Version 4 controls: every slider position is one drawn pattern, never a mix of two. Whole counts come from steps.ts. */
function steppedFamily(id: Exclude<FamilyId, NewFamilyId | 'drawn' | 'custom'>, ct: Record<string, number>, cx: Ctx, zoneAt: (x: number, y: number) => number): Resolved {
  switch (id) {
    case 'pillow': {
      const count = rung(cushionCounts(cx), ct.cushions)
      // The hexagonal norm is circular at exponents 2 and 4. Use only
      // the monotone branch above 4 for a single hexagonal cushion.
      const plan = cx.hex && count === 1 ? 0.4 + 0.6 * ct.plan : ct.plan / (3 - 2 * ct.plan)
      return resolvePillow({ ...ct, plan }, cx, count)
    }
    case 'fluted':
      return turnedFlutes(ct, cx)
    case 'terrace':
      return contourTerrace(ct, cx)
    case 'cell':
    case 'voronoi':
      return cellProfiles(ct, cx, zoneAt, id === 'voronoi')
    case 'coffer':
      return cofferPockets(ct, cx)
    case 'arc':
      return scaleArcs(ct, cx)
    case 'quarter':
      return resolveQuarter(ct, cx, rung(quarterGrids(cx), ct.motifSize === 1 ? 0 : 1 - ct.motifSize - 1e-6))
  }
}

// Leave room either side of the generator's natural depth.
const PATTERN_BOLD = 1.4

function resolveFamily(id: FamilyId, shape: ShapeSpec, cx: Ctx, zoneAt: (x: number, y: number) => number, cellMm = 2.5): Resolved {
  const ct = controlsFor(shape, id)
  if (id === 'drawn' || id === 'custom' || isNewFamily(id)) {
    const outline = cx.hex ? 'hexagon' : cx.W === cx.H ? 'square' : 'rectangle'
    const tile: SizeSpec = { outline, widthMm: cx.W, heightMm: cx.H }
    const field = id === 'custom' ? builderField(shape.recipe, tile)
      : id === 'drawn' ? drawingField(shape.drawing, tile, cellMm) : patternField(id, tile, cx.seed, ct)
    return {
      params: ct,
      ampMm: field.depthMm * PATTERN_BOLD,
      fill: (grid, out) => forEachNode(grid, (k, x, y) => { out[k] = field.height(x, y) }),
    }
  }
  if (shape.reliefVersion !== undefined) return steppedFamily(id, ct, cx, zoneAt)
  switch (id) {
    case 'pillow':
      return resolvePillow(ct, cx)
    case 'terrace':
      return resolveTerrace(ct, cx)
    case 'voronoi':
      return resolveCell(ct, cx, zoneAt, true)
    case 'quarter':
      return resolveQuarter(ct, cx)
    case 'cell':
      return resolveCell(ct, cx, zoneAt)
    case 'coffer':
      return resolveCoffer(ct, cx, zoneAt)
    case 'arc':
      return resolveArc(ct, cx)
    case 'fluted':
    default:
      return resolveFluted(ct, cx)
  }
}

/* ---------------------------------------------------------------- filters */

/**
 * In place: h = sg * min over q of (sg * h[q]) + alpha * (p - q)^2 along a strided line. sg = 1 erodes, sg = -1 dilates
 * (the erosion of the negated field, negated back: the same arithmetic as negating around it, without the passes).
 */
function paraErodeLine(h: Float32Array, start: number, stride: number, n: number, alpha: number, f: Float64Array, v: Int32Array, z: Float64Array, sg: number, gq: Float64Array) {
  // gq[q] = f[q] + alpha q^2 holds the same double the original expression produced inline.
  for (let q = 0, o = start; q < n; q++, o += stride) {
    const fq = sg * h[o]
    f[q] = fq
    gq[q] = fq + alpha * q * q
  }
  let k = 0
  v[0] = 0
  z[0] = -Infinity
  z[1] = Infinity
  const a2 = 2 * alpha
  for (let q = 1; q < n; q++) {
    const g = gq[q]
    let vk = v[k]
    let s = (g - gq[vk]) / (a2 * (q - vk))
    while (s <= z[k]) {
      k--
      vk = v[k]
      s = (g - gq[vk]) / (a2 * (q - vk))
    }
    k++
    v[k] = q
    z[k] = s
    z[k + 1] = Infinity
  }
  k = 0
  for (let q = 0, o = start; q < n; q++, o += stride) {
    while (z[k + 1] < q) k++
    const d = q - v[k]
    h[o] = sg * (alpha * d * d + f[v[k]])
  }
}
const paraScratch = { n: 0, f: new Float64Array(0), v: new Int32Array(0), z: new Float64Array(0), g: new Float64Array(0) }
function paraErode(h: Float32Array, nx: number, ny: number, c: number, R: number, sg = 1) {
  const alpha = (c * c) / (2 * R)
  const n = Math.max(nx, ny)
  if (paraScratch.n < n) Object.assign(paraScratch, { n, f: new Float64Array(n), v: new Int32Array(n), z: new Float64Array(n + 1), g: new Float64Array(n) })
  const { f, v, z, g } = paraScratch
  for (let j = 0; j < ny; j++) paraErodeLine(h, j * nx, 1, nx, alpha, f, v, z, sg, g)
  for (let i = 0; i < nx; i++) paraErodeLine(h, i, nx, ny, alpha, f, v, z, sg, g)
}
function negate(h: Float32Array) {
  for (let k = 0; k < h.length; k++) h[k] = -h[k]
}
function paraOpen(h: Float32Array, nx: number, ny: number, c: number, R: number) {
  paraErode(h, nx, ny, c, R, 1)
  paraErode(h, nx, ny, c, R, -1)
}
function paraClose(h: Float32Array, nx: number, ny: number, c: number, R: number) {
  paraErode(h, nx, ny, c, R, -1)
  paraErode(h, nx, ny, c, R, 1)
}

/** Sliding minimum (sg = 1) or maximum (sg = -1) of half-width w over one row (monotonic deque). */
function slidingMin(src: Float32Array, off: number, n: number, w: number, dst: Float32Array, dq: Int32Array, sg: number) {
  // Narrow windows: read them directly. The value is the window's minimum (or maximum) either way.
  if (w <= 4) {
    for (let i = 0; i < n; i++) {
      const a = i - w < 0 ? 0 : i - w
      const b = i + w > n - 1 ? n - 1 : i + w
      let m = src[off + a]
      if (sg > 0) for (let t = a + 1; t <= b; t++) { const v = src[off + t]; if (v < m) m = v }
      else for (let t = a + 1; t <= b; t++) { const v = src[off + t]; if (v > m) m = v }
      dst[off + i] = m
    }
    return
  }
  let head = 0
  let tail = 0
  let next = 0
  for (let i = 0; i < n; i++) {
    const hi = Math.min(n - 1, i + w)
    while (next <= hi) {
      const val = src[off + next]
      // The maximum of h is minus the minimum of -h: the same comparisons with the inequality turned round.
      if (sg > 0) while (tail > head && src[off + dq[tail - 1]] >= val) tail--
      else while (tail > head && src[off + dq[tail - 1]] <= val) tail--
      dq[tail++] = next
      next++
    }
    while (dq[head] < i - w) head++
    dst[off + i] = src[off + dq[head]]
  }
}
const discScratch: { N: number; rows: Float32Array[]; dq: Int32Array } = { N: 0, rows: [], dq: new Int32Array(0) }
/**
 * Flat disc erosion (min filter, sg = 1) or dilation (max filter, sg = -1), radius in cells, into out.
 * Dilation gives exactly what negating, eroding and negating back gave, without the copies.
 */
function discErode(h: Float32Array, nx: number, ny: number, rCells: number, sg = 1, out = new Float32Array(nx * ny)): Float32Array {
  const ry = Math.floor(rCells)
  const N = nx * ny
  const widths: number[] = []
  for (let dy = 0; dy <= ry; dy++) widths.push(Math.floor(Math.sqrt(rCells * rCells - dy * dy) + 1e-9))
  const distinct = Array.from(new Set(widths))
  if (discScratch.N !== N || discScratch.dq.length < nx) Object.assign(discScratch, { N, rows: [], dq: new Int32Array(nx) })
  while (discScratch.rows.length < distinct.length) discScratch.rows.push(new Float32Array(N))
  const byWidth = new Map<number, Float32Array>()
  const dq = discScratch.dq
  distinct.forEach((w, t) => {
    const dst = discScratch.rows[t]
    for (let j = 0; j < ny; j++) slidingMin(h, j * nx, nx, w, dst, dq, sg)
    byWidth.set(w, dst)
  })
  out.set(byWidth.get(widths[0]) as Float32Array)
  for (let dy = 1; dy <= ry; dy++) {
    const src = byWidth.get(widths[dy]) as Float32Array
    const off = dy * nx
    // Same comparisons as a single loop with bounds checks, split into ranges.
    if (sg > 0) {
      for (let k = off; k < N; k++) if (src[k - off] < out[k]) out[k] = src[k - off]
      for (let k = 0; k + off < N; k++) if (src[k + off] < out[k]) out[k] = src[k + off]
    } else {
      for (let k = off; k < N; k++) if (src[k - off] > out[k]) out[k] = src[k - off]
      for (let k = 0; k + off < N; k++) if (src[k + off] > out[k]) out[k] = src[k + off]
    }
  }
  return out
}
function discOpen(h: Float32Array, nx: number, ny: number, r: number): Float32Array {
  const e = discErode(h, nx, ny, r, 1)
  return discErode(e, nx, ny, r, -1, e === h ? undefined : new Float32Array(nx * ny))
}
function discClose(h: Float32Array, nx: number, ny: number, r: number): Float32Array {
  const d = discErode(h, nx, ny, r, -1)
  return discErode(d, nx, ny, r, 1, new Float32Array(nx * ny))
}

/**
 * Area opening (union-find, Meijster and Wilkinson): every connected part of every upper level set
 * smaller than minArea nodes is lowered to the level where it joins a larger part. Removes small
 * islands, such as rib fragments caught in a tile corner, without touching anything larger.
 */
const areaScratch = { N: 0, q: new Uint16Array(0), count: new Uint32Array(65537), order: new Int32Array(0), parent: new Int32Array(0), area: new Int32Array(0) }
function areaOpen(h: Float32Array, nx: number, ny: number, mask: Uint8Array, minArea: number) {
  const N = nx * ny
  let lo = Infinity
  let hi = -Infinity
  for (let k = 0; k < N; k++) {
    if (h[k] < lo) lo = h[k]
    if (h[k] > hi) hi = h[k]
  }
  if (!(hi > lo)) return
  const BINS = 65536
  if (areaScratch.N !== N) Object.assign(areaScratch, { N, q: new Uint16Array(N), order: new Int32Array(N), parent: new Int32Array(N), area: new Int32Array(N) })
  const { q, order, parent, area } = areaScratch
  const count = areaScratch.count
  count.fill(0)
  for (let k = 0; k < N; k++) {
    const b = Math.min(BINS - 1, Math.floor(((h[k] - lo) / (hi - lo)) * (BINS - 1)))
    q[k] = b
    count[BINS - 1 - b]++
  }
  for (let b = 1; b <= BINS; b++) count[b] += count[b - 1]
  for (let k = N - 1; k >= 0; k--) order[--count[BINS - 1 - q[k]]] = k
  parent.fill(-1)
  area.fill(0)
  const find = (a: number) => {
    let r = a
    while (parent[r] !== r) r = parent[r]
    while (parent[a] !== r) {
      const n = parent[a]
      parent[a] = r
      a = n
    }
    return r
  }
  for (let t = 0; t < N; t++) {
    const p = order[t]
    parent[p] = p
    area[p] = mask[p] ? 1 : minArea
    const i = p % nx
    // The four neighbours in the same order as before (left, right, below, above), without an array per node.
    for (let e = 0; e < 4; e++) {
      const nb = e === 0 ? (i > 0 ? p - 1 : -1) : e === 1 ? (i < nx - 1 ? p + 1 : -1) : e === 2 ? (p >= nx ? p - nx : -1) : p + nx < N ? p + nx : -1
      if (nb < 0 || parent[nb] < 0) continue
      const r = find(nb)
      if (r === p) continue
      if (h[r] === h[p] || area[r] < minArea) {
        parent[r] = p
        area[p] = Math.min(minArea, area[p] + area[r])
      } else area[p] = minArea
    }
  }
  // Resolve from the lowest node upward: a node takes its root's level when its part was too small.
  for (let t = N - 1; t >= 0; t--) {
    const p = order[t]
    const r = parent[p]
    if (r !== p) h[p] = h[r]
  }
}

/** Largest k-Lipschitz function below h (two-pass chamfer). */
function slopeLimit(h: Float32Array, nx: number, ny: number, c: number, k: number) {
  const a = k * c
  const b = k * c * Math.SQRT2
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const p = j * nx + i
      let v = h[p]
      if (i > 0) v = Math.min(v, h[p - 1] + a)
      if (j > 0) {
        v = Math.min(v, h[p - nx] + a)
        if (i > 0) v = Math.min(v, h[p - nx - 1] + b)
        if (i < nx - 1) v = Math.min(v, h[p - nx + 1] + b)
      }
      h[p] = v
    }
  }
  for (let j = ny - 1; j >= 0; j--) {
    for (let i = nx - 1; i >= 0; i--) {
      const p = j * nx + i
      let v = h[p]
      if (i < nx - 1) v = Math.min(v, h[p + 1] + a)
      if (j < ny - 1) {
        v = Math.min(v, h[p + nx] + a)
        if (i < nx - 1) v = Math.min(v, h[p + nx + 1] + b)
        if (i > 0) v = Math.min(v, h[p + nx - 1] + b)
      }
      h[p] = v
    }
  }
}

function blur3(h: Float32Array, nx: number, ny: number) {
  const t = new Float32Array(h.length)
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const p = j * nx + i
      const l = h[i > 0 ? p - 1 : p]
      const r = h[i < nx - 1 ? p + 1 : p]
      t[p] = 0.25 * l + 0.5 * h[p] + 0.25 * r
    }
  }
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const p = j * nx + i
      const d = t[j > 0 ? p - nx : p]
      const u = t[j < ny - 1 ? p + nx : p]
      h[p] = 0.25 * d + 0.5 * t[p] + 0.25 * u
    }
  }
}

// Separable Gaussian on the padded grid. Keep the shoulder width in mm
// when the sampling resolution changes.
function smoothField(h: Float32Array, nx: number, ny: number, sigmaCells: number) {
  const radius = Math.ceil(3 * sigmaCells)
  const weights = new Float64Array(radius + 1)
  let sum = 1
  for (let d = 1; d <= radius; d++) {
    weights[d] = Math.exp(-0.5 * (d / sigmaCells) ** 2)
    sum += 2 * weights[d]
  }
  function filter(src: Float32Array, dst: Float32Array, n: number, stride: number, lines: number, step: number) {
    for (let line = 0; line < lines; line++) {
      for (let i = 0, k = line * step; i < n; i++, k += stride) {
        let value = src[k]
        for (let d = 1; d <= radius; d++) {
          value += weights[d] * (src[k - stride * Math.min(i, d)] + src[k + stride * Math.min(n - 1 - i, d)])
        }
        dst[k] = value / sum
      }
    }
  }
  const tmp = new Float32Array(h.length)
  filter(h, tmp, nx, 1, ny, nx)
  filter(tmp, h, ny, nx, nx, 1)
}

/* ---------------------------------------------------------------- public */

/** Radius designed into the raw profiles, a little over the filter radius so the filters leave them alone. */
function filletRadius(softness: number): number {
  return softRadius(softness) * 1.12
}

function softRadius(softness: number): number {
  return lerp(R_CRISP, R_SOFT, clamp(Number.isFinite(softness) ? softness : 0.5, 0, 1))
}

function prepare(shape: ShapeSpec, size: SizeSpec, cellMm = 2.5) {
  const softness = clamp(Number.isFinite(shape.softness) ? shape.softness : 0.5, 0, 1)
  // At a shared hexagonal corner three cushion shoulders meet. Start
  // beyond the tight radius that would force the entire tile shallower.
  const cushionSeam = shape.reliefVersion !== undefined && shape.primary === 'pillow' && shape.borderMm === 0 && size.outline === 'hexagon'
  const soft = cushionSeam ? lerp(0.35, 1, softness) : softness
  const cx = makeCtx(size, shape.seed, soft, shapeBorderMm(shape))
  const sd = outlineSignedDistance(size)
  const zsd = insetSignedDistance(size, cx.borderMm, ZONE_CORNER)
  const zoneAt = (x: number, y: number) => -zsd(x, y)
  const prim = resolveFamily(shape.primary, shape, cx, zoneAt, cellMm)
  const sec = shape.secondary ? resolveFamily(shape.secondary, shape, cx, zoneAt) : null
  const blend = clamp(Number.isFinite(shape.blend) ? shape.blend : 0.5, 0, 1)
  const mode: 'fade' | 'layer' = shape.blendMode === 'layer' ? 'layer' : 'fade'
  return { cx, sd, zoneAt, prim, sec, blend, mode, soft }
}

/** Diagnostics of the most recent buildHeightfield call (how many filter passes were needed). */
export const lastBuildStats: { attempts: number; ms: Record<string, number>; last: string } = { attempts: 0, ms: {}, last: '' }
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
function lap(name: string, t0: number): number {
  const t = now()
  lastBuildStats.ms[name] = (lastBuildStats.ms[name] ?? 0) + (t - t0)
  return t
}

// A hex neighbour shifts by half a tile vertically and sqrt(3) times that
// horizontally. Keep both shifts close to whole cells through the filters.
function hexPatternCell(half: number, requested: number) {
  let rows = Math.ceil(half / requested)
  while (Math.abs(rows * SQRT3 - Math.round(rows * SQRT3)) > 0.03) rows++
  return half / rows
}

// A sloping edge crosses different fractions of a cell on its two sides.
// Fit one line to each pair of row segments used by bilinear sampling.
function joinHexRows(data: Float32Array, nx: number, pad: number, period: number) {
  const centre = (nx - 1) / 2
  const half = period / 2, shift = half * SQRT3
  for (let j = 0; j < period; j++) {
    const right = (pad + j) * nx, left = (pad + (j + half) % period) * nx
    const x = centre + (period - Math.abs(j - half)) / SQRT3
    const lo = Math.floor(x - 1 / SQRT3), hi = Math.ceil(x + 1 / SQRT3)
    const start = Math.floor(x - shift - 1 / SQRT3), end = Math.ceil(x - shift + 1 / SQRT3)
    const low = Math.min(lo, start + shift), high = Math.max(hi, end + shift)
    const a = (data[right + lo] + data[left + start]) / 2
    const b = (data[right + hi] + data[left + end]) / 2
    const slope = (b - a) / (high - low)
    for (let i = lo; i <= hi; i++) data[right + i] = a + slope * (i - low)
    for (let i = start; i <= end; i++) data[left + i] = a + slope * (i + shift - low)
  }
}

// Interpolate after the radius and width filters. Two nearby inputs can
// otherwise land on different passes. Keep presets and whole counts exact.
const tenths = Array.from({ length: 11 }, (_, i) => i / 10)
const softnessStops = [0, 0.2, 0.35, 0.5, 0.7, 0.85, 1]
const stops: Partial<Record<FamilyId, Record<string, number[]>>> = {
  drops: { drops: [0, 0.4, 0.7, 1] },
  craters: { crowd: [0, 1 / 6, 0.2, 2 / 6, 0.5, 4 / 6, 0.8, 1], softness: softnessStops },
  weave: { size: [0, 0.5, 1] },
  herringbone: { size: tenths, soft: tenths },
  labyrinth: { size: [0, 0.12, ...tenths.slice(2)] },
  whirl: { softness: softnessStops },
  grain: { knots: tenths },
  rings: { size: tenths, softness: softnessStops },
}

// Only retain intermediate fields. Callers can edit the returned samples.
const endpoints = new Map<string, Heightfield>()
function endpoint(shape: ShapeSpec, size: SizeSpec, cellMm: number) {
  const key = JSON.stringify([shape, size, cellMm])
  const cached = endpoints.get(key)
  if (cached) return cached
  const field = buildFiltered(shape, size, { cellMm })
  if (field.data.length <= 100000) {
    if (endpoints.size >= 8) endpoints.delete(endpoints.keys().next().value!)
    endpoints.set(key, field)
  }
  return field
}

function mixFields(a: Heightfield, b: Heightfield, t: number): Heightfield {
  const { nx, ny, cellMm, mask } = a
  const pad = a.continuation?.pad ?? 0
  const width = nx + 2 * pad
  const data = (a.continuation?.data ?? a.data).slice()
  if (pad === (b.continuation?.pad ?? 0)) {
    const other = b.continuation?.data ?? b.data
    for (let k = 0; k < data.length; k++) data[k] += t * (other[k] - data[k])
  } else {
    // The flush grid may have a different pitch. Sample the framed
    // surface at the same physical positions, with zero outside it.
    const ratio = cellMm / b.cellMm
    for (let j = 0; j < ny + 2 * pad; j++) {
      const y = (j - pad - (ny - 1) / 2) * ratio + (b.ny - 1) / 2
      const row = Math.floor(y)
      for (let i = 0; i < width; i++) {
        const x = (i - pad - (nx - 1) / 2) * ratio + (b.nx - 1) / 2
        const col = Math.floor(x)
        let z = 0
        if (row >= 0 && row < b.ny - 1 && col >= 0 && col < b.nx - 1) {
          const k = row * b.nx + col
          z = lerp(lerp(b.data[k], b.data[k + 1], x - col),
            lerp(b.data[k + b.nx], b.data[k + b.nx + 1], x - col), y - row)
        }
        const k = j * width + i
        data[k] += t * (z - data[k])
      }
    }
  }
  if (!pad) return { ...a, mask: mask.slice(), data }
  const field = { ...a, mask: mask.slice(), data: new Float32Array(nx * ny), continuation: { pad, data } }
  copyFace(field)
  return field
}

function copyFace(field: Heightfield) {
  if (!field.continuation) return
  const { nx, ny, data, mask } = field
  const { pad, data: full } = field.continuation
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (mask[j * nx + i]) data[j * nx + i] = full[(j + pad) * (nx + 2 * pad) + i + pad]
  }
}

function interpolate(shape: ShapeSpec, size: SizeSpec, cellMm: number): Heightfield | null {
  const atShape = (spec: ShapeSpec): Heightfield => interpolate(spec, size, cellMm) ?? endpoint(spec, size, cellMm)
  const border = shapeBorderMm(shape)
  if (border > 0 && border < FRAME_FADE_MM) {
    const flush = atShape({ ...shape, borderMm: 0 })
    const framed = atShape({ ...shape, borderMm: FRAME_FADE_MM })
    const t = border / FRAME_FADE_MM
    const field = mixFields(flush, framed, lerp(t, sstep(t), 0.6))
    if (field.continuation) field.continuation.partialBorderMm = border
    return field
  }
  for (const id of [shape.primary, shape.blend > 0 ? shape.secondary : null]) {
    if (!id) continue
    const axes = stops[id]
    if (!axes) continue
    const ct = controlsFor(shape, id)
    for (const [key, values] of Object.entries(axes)) {
      const value = key === 'softness' ? shape.softness : ct[key]
      const i = values.findIndex(v => v >= value)
      if (i <= 0 || values[i] === value) continue
      const at = (v: number) => atShape(key === 'softness' ? { ...shape, softness: v }
        : { ...shape, controls: { ...shape.controls, [id]: { ...ct, [key]: v } } })
      return mixFields(at(values[i - 1]), at(values[i]), (value - values[i - 1]) / (values[i] - values[i - 1]))
    }
  }
  return null
}

export function buildHeightfield(shape: ShapeSpec, size: SizeSpec, opts?: { cellMm?: number }): Heightfield {
  if (shape.reliefVersion !== 5) return buildFiltered(shape, size, opts)
  const field = interpolate(shape, size, opts?.cellMm ?? 2.5)
  if (!field) return buildFiltered(shape, size, opts)
  // Mixing can expose a section that neither endpoint had. Keep the
  // flat part of the frame clear during any extra smoothing.
  if (checkMould(field, shape, size).ok) return field
  const pad = field.continuation?.pad ?? 0
  const data = field.continuation?.data ?? field.data
  const distance = pad ? null : inwardDistance(field, size)
  const edge = shapeBorderMm(shape) - field.cellMm / 2
  let pass = 0
  do {
    blur3(data, field.nx + 2 * pad, field.ny + 2 * pad)
    for (let k = 0; k < data.length; k++) {
      if (distance && (!field.mask[k] || distance[k] < edge)) data[k] = 0
      else if (pass >= 4) data[k] *= 0.9
    }
    copyFace(field)
    pass++
  } while (!checkMould(field, shape, size).ok)
  return field
}

function buildFiltered(shape: ShapeSpec, size: SizeSpec, opts?: { cellMm?: number }): Heightfield {
  const requested = clamp(opts?.cellMm ?? 2.5, 0.5, 10)
  lastBuildStats.ms = {}
  let tt = now()
  const { cx, sd, zoneAt, prim, sec, blend, mode, soft } = prepare(shape, size, requested)
  const continuous = shape.reliefVersion !== undefined
  const secondary = sec && !(blend <= 0 && (mode === 'fade' || continuous)) ? shape.secondary : null
  const drawn = shape.primary === 'drawn'
  const custom = shape.primary === 'custom'
  const pattern = custom || drawn || isNewFamily(shape.primary) || (!!secondary && isNewFamily(secondary))
  // Whirl, Drops and Target petals continue into the padding without repeating.
  const repeat = (!drawn || !!shape.drawing?.wrap) && shape.primary !== 'whirl' && shape.primary !== 'drops' && shape.primary !== 'petals' &&
    secondary !== 'whirl' && secondary !== 'drops' && secondary !== 'petals'
  const flush = cx.borderMm === 0
  const unit = cx.hex ? cx.spanY : gcdMm(cx.W, cx.H)
  const c = flush && cx.hex && repeat && (custom || drawn || isNewFamily(shape.primary))
    ? hexPatternCell(unit, requested)
    : flush && unit ? unit / Math.ceil(unit / requested) : requested
  const pad = flush ? Math.ceil(64 / c) : 0
  const nx = Math.ceil(cx.bbW / c - 1e-6) + 1 + 2 * pad
  const ny = Math.ceil(cx.bbH / c - 1e-6) + 1 + 2 * pad
  const N = nx * ny
  const { x0, y0 } = gridOrigin({ nx, ny, cellMm: c })
  const dIn = new Float32Array(N)
  const dZone = new Float32Array(N)
  const mask = new Uint8Array(N)
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x = x0 + i * c
      const y = y0 + j * c
      const d = -sd(x, y)
      dIn[j * nx + i] = d
      dZone[j * nx + i] = zoneAt(x, y)
      mask[j * nx + i] = flush || d > 0 ? 1 : 0
    }
  }
  const live = new Uint8Array(N)
  for (let k = 0; k < N; k++) live[k] = flush || dZone[k] > -c ? 1 : 0
  const g: Grid = { nx, ny, c, x0, y0, dIn, live }
  tt = lap('setup', tt)

  // 1 + 2. Families and blend, in millimetres.
  const h = new Float32Array(N)
  const up = new Float32Array(N)
  prim.fill(g, up)
  if (!sec || !secondary) {
    for (let k = 0; k < N; k++) h[k] = prim.ampMm * up[k]
  } else {
    const us = new Float32Array(N)
    sec.fill(g, us)
    if (mode === 'layer') {
      // Both families stay readable: the primary eases off a little as the secondary comes up.
      // From version 4 on, amount 0 is the first shape alone.
      const ws = sec.ampMm * lerp(continuous ? 0 : LAYER_MIN, LAYER_MAX, blend)
      let wp = prim.ampMm * (1 - 0.3 * blend)
      // Within the depth limit the secondary keeps its share: the primary gives way first (never below 40%),
      // so a tall family such as a pillow cannot flatten the one laid over it.
      if (wp + ws > MAX_DEPTH) wp = Math.max(0.4 * prim.ampMm, MAX_DEPTH - ws)
      for (let k = 0; k < N; k++) h[k] = wp * up[k] + ws * us[k]
    } else {
      const alongX = cx.bbW >= cx.bbH
      const full = alongX ? cx.bbW : cx.bbH
      const span = continuous ? full - 2 * cx.borderMm : full
      // Version 4 sweeps a shorter change across the tile, and sets off without a pause at either end.
      const wt = (continuous ? 0.4 : 0.6) * span
      const at = continuous ? lerp(0.11, 0.89, blend) : blend
      const uc = (0.5 - at) * (span + wt)
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const k = j * nx + i
          const u = alongX ? x0 + i * c : y0 + j * c
          const phase = 2 * Math.PI * u / (alongX ? cx.spanX : cx.spanY)
          const t = flush ? sstep(at + Math.sin(phase) * Math.min(at, 1 - at)) : sstep((u - uc) / wt + 0.5)
          const weight = continuous && blend >= 1 ? 1 : t
          h[k] = (1 - weight) * prim.ampMm * up[k] + weight * sec.ampMm * us[k]
        }
      }
    }
  }

  tt = lap('families', tt)
  // Keep the initial filter narrow. Round the shoulders with the radius below.
  if (pattern) smoothField(h, nx, ny, 1.8 / c)
  // 3. Edge envelope.
  const env = new Float32Array(N)
  for (let k = 0; k < N; k++) {
    env[k] = flush ? Infinity : mask[k] ? envelope(dZone[k]) : 0
    h[k] = mask[k] ? clamp(h[k], 0, env[k]) : 0
  }
  // 4. Slope limit: per-axis slope 4 keeps the gradient under tan(80 deg).
  slopeLimit(h, nx, ny, c, 4)
  const depth = clamp(Number.isFinite(shape.depth) ? shape.depth : 0.6, 0, 1)
  const minArea = Math.ceil(MIN_ISLAND_MM2 / (c * c))
  let w: Float32Array = h
  const sections = (field: Float32Array) => measureFeatures(field, nx, ny, c, mask, dIn, 1, 2, flush)
  const surface = (field: Float32Array) => surfaceStats(field, nx, ny, c, mask, dIn, cx.borderMm)
  const withinLimits = (feat: ReturnType<typeof sections>, surf: ReturnType<typeof surface>) =>
    feat.minFeatureMm >= MOULD.minFeatureMm &&
    feat.worstRatio <= MOULD.maxDepthToWidth &&
    surf.minConvexRadiusMm >= MOULD.minRadiusMm &&
    surf.minConcaveRadiusMm >= MOULD.minRadiusMm &&
    surf.minEdgeFilletMm >= MOULD.edgeRadiusMm &&
    surf.maxSlope <= Math.tan((90 - MOULD.minDraftDeg) * Math.PI / 180) &&
    surf.maxDepthMm <= MOULD.maxDepthMm && surf.borderDirty === 0
  // Steps 5 to 7. The result is measured with the mould check; if any figure lands inside the safety
  // margin, the filters run again a notch stronger (wider disc, larger ball, wider edge fillet).
  // Pass 0 applies the flat-disc width filters only near the edge, where the edge ramp cuts the pattern:
  // the family profiles are drawn legal, and a flat disc would shave their gentle slopes into small facets.
  // The new patterns keep the disc at the frame on every pass. Try less
  // depth before widening the shoulders, to preserve flat tops and joins.
  // Patterns whose lines meet at narrow angles start with the full width filter, so a drag never switches between passes.
  const firstPass = pattern || !continuous ? 0 : shape.primary === 'voronoi' ? 2 : shape.primary === 'arc' || (shape.primary === 'terrace' && !flush) ? 1 : 0
  const lastPass = pattern ? 3 : 4
  for (let pass = firstPass; pass <= lastPass; pass++) {
    const attempt = pattern ? pass : Math.max(0, pass - 1)
    const disc = DISC + 1.25 * attempt
    const R = softRadius(pattern ? soft * soft : soft) + attempt
    const edgeR = EDGE_FILLET + 0.5 + 2 * attempt
    // 5. Width filters, then small islands and small pits.
    const rc = disc / c
    const edgeOnly = pattern || pass === 0
    w = rc >= 1 && (!flush || !edgeOnly) ? discClose(discOpen(h, nx, ny, rc), nx, ny, rc) : Float32Array.from(h)
    if (!flush && edgeOnly) {
      for (let k = 0; k < N; k++) {
        let t = sstep((dZone[k] - EDGE_BAND) / 25)
        // Slivers cut by the frame change by most of their height; crests that are merely shaved keep their shape.
        if (continuous) t = Math.max(t, 1 - sstep((Math.abs(h[k] - w[k]) / prim.ampMm - 0.3) / 0.3))
        if (t > 0) w[k] += t * (h[k] - w[k])
      }
    }
    tt = lap('disc', tt)
    if (!flush) {
      areaOpen(w, nx, ny, mask, minArea)
      negate(w)
      areaOpen(w, nx, ny, mask, minArea)
      negate(w)
    }
    tt = lap('area', tt)
    // 6. Radius filters.
    paraOpen(w, nx, ny, c, R)
    paraClose(w, nx, ny, c, R)
    // 7. Settle, then the edge transition: a wider rolling ball near the border, faded out inward.
    if (pattern) smoothField(w, nx, ny, (3.6 + 0.5 * attempt) / c)
    else blur3(w, nx, ny)
    if (!flush) {
      const we = Float32Array.from(w)
      paraClose(we, nx, ny, c, edgeR)
      for (let k = 0; k < N; k++) {
        if (!mask[k]) {
          w[k] = 0
          continue
        }
        const t = 1 - sstep((dZone[k] - EDGE_FILLET - 4 - 2 * attempt) / (14 + 4 * attempt))
        w[k] = clamp(w[k] + t * (we[k] - w[k]), 0, env[k])
      }
      // Capping can leave a convex crease where a filled hollow met the envelope: roll the ball under it once more.
      paraOpen(w, nx, ny, c, R)
    } else if (repeat) {
      // Discard filter end effects before measuring. Repeat the central
      // samples exactly wherever the translation is a whole grid step.
      const periodY = Math.round(cx.H / c), periodX = Math.round(cx.spanX / c)
      if (custom && cx.hex) joinHexRows(w, nx, pad, periodY)
      for (let j = 0; j < ny; j++) {
        const row = pad + ((j - pad) % periodY + periodY) % periodY
        for (let i = 0; i < nx; i++) {
          const col = cx.hex ? i : pad + ((i - pad) % periodX + periodX) % periodX
          w[j * nx + i] = w[row * nx + col]
        }
      }
    }
    tt = lap('ball', tt)
    let maxH = 0
    for (let k = 0; k < N; k++) if (w[k] > maxH) maxH = w[k]
    let s = 1
    const feat = sections(w)
    if (maxH > 0.05) {
      if (feat.worstRatio > RATIO) s = RATIO / feat.worstRatio
      if (maxH * s > MAX_DEPTH) s = MAX_DEPTH / maxH
    }
    if (pattern && pass > 0) s *= 0.9 - 0.05 * attempt
    tt = lap('measure', tt)
    // Decide on the Bold version of this design: any shallower depth is a vertical scale of it,
    // which only widens radii and lowers slopes, so the shape never changes as depth moves.
    const boldField = new Float32Array(N)
    for (let k = 0; k < N; k++) boldField[k] = w[k] * s
    const surf = surface(boldField)
    const okm =
      feat.minFeatureMm >= MOULD.minFeatureMm + 0.5 &&
      surf.minConvexRadiusMm >= MOULD.minRadiusMm + 0.3 &&
      surf.minConcaveRadiusMm >= MOULD.minRadiusMm + 0.3 &&
      surf.minEdgeFilletMm >= MOULD.edgeRadiusMm + 0.1 &&
      surf.maxSlope <= Math.tan(((90 - MOULD.minDraftDeg - 2) * Math.PI) / 180) &&
      surf.borderDirty === 0
    lastBuildStats.attempts = pass - firstPass + 1
    lastBuildStats.last = `feat ${feat.minFeatureMm.toFixed(2)} ${feat.minKind} cvx ${surf.minConvexRadiusMm.toFixed(2)} ccv ${surf.minConcaveRadiusMm.toFixed(2)} edge ${surf.minEdgeFilletMm.toFixed(2)} slope ${surf.maxSlope.toFixed(2)}`
    const whisper = clamp(WHISPER_MM / (maxH * s), WHISPER_MIN, 0.65)
    const f = (custom || drawn || isNewFamily(shape.primary)) && !secondary
      ? s * lerp(2 - PATTERN_BOLD, PATTERN_BOLD, depth) / PATTERN_BOLD
      : s * (continuous ? lerp(whisper, 1, depth * (1.3 - 0.3 * depth)) : depthFactor(maxH * s, depth))
    for (let k = 0; k < N; k++) w[k] = mask[k] ? w[k] * f : 0
    tt = lap('check', tt)
    // A scaled surface can expose a different local section. Check the
    // selected depth too, and soften any residual small features.
    if ((okm || continuous || pattern) && withinLimits(sections(w), surface(w))) break
    if (pattern && pass === 0) {
      for (let k = 0; k < N; k++) w[k] *= 0.9
      if (withinLimits(sections(w), surface(w))) break
    }
    if (pass === lastPass) {
      let settle = 0
      while (!withinLimits(sections(w), surface(w))) {
        blur3(w, nx, ny)
        if (custom && flush) {
          const period = Math.round(cx.H / c)
          if (cx.hex) joinHexRows(w, nx, pad, period)
          w.copyWithin((pad + period) * nx, pad * nx, (pad + 1) * nx)
          if (!cx.hex) for (let j = 0; j < ny; j++) w[j * nx + nx - pad - 1] = w[j * nx + pad]
        }
        const reduce = ++settle > 4 ? 0.9 : 1
        for (let k = 0; k < N; k++) w[k] = Math.min(env[k], reduce * w[k])
      }
    }
  }
  const result: Heightfield = { nx, ny, cellMm: c, widthMm: cx.bbW, heightMm: cx.bbH, data: w, mask }
  if (shape.primary === 'quarter' && !sec && !cx.hex) result.turnDeg = cx.W === cx.H ? 90 : 180
  if (flush) {
    result.nx -= 2 * pad
    result.ny -= 2 * pad
    result.continuation = { pad, data: w }
    result.data = new Float32Array(result.nx * result.ny)
    result.mask = new Uint8Array(result.data.length)
    for (let j = 0; j < result.ny; j++) for (let i = 0; i < result.nx; i++) {
      const k = j * result.nx + i
      if (sd(x0 + (i + pad) * c, y0 + (j + pad) * c) > 1e-7) continue
      result.mask[k] = 1
      result.data[k] = w[(j + pad) * nx + i + pad]
    }
  }
  return result
}

/** The actual millimetre values used per family, for the internal brief email. */
export function resolvedParams(shape: ShapeSpec, size: SizeSpec): Record<string, unknown> {
  const { cx, prim, sec, blend, mode, soft } = prepare(shape, size)
  const s = normSize(size)
  return {
    outline: s.outline,
    sizeMm: s.outline === 'hexagon' ? `${s.widthMm} across flats` : `${s.widthMm} x ${s.heightMm}`,
    boundingBoxMm: `${r1(cx.bbW)} x ${r1(cx.bbH)}`,
    primary: { ...prim.params, boldAmplitudeTargetMm: r1(prim.ampMm) },
    secondary: sec ? { ...sec.params, boldAmplitudeTargetMm: r1(sec.ampMm) } : null,
    blend: sec ? { mode, amount: r1(blend), note: mode === 'fade' ? 'primary to secondary along the long axis' : 'secondary over primary at up to half amplitude' } : null,
    depth: r1(clamp(shape.depth, 0, 1)),
    softness: r1(soft),
    minCrestValleyRadiusMm: r1(softRadius(soft)),
    flatBorderMm: cx.borderMm,
    edgeFilletMm: cx.borderMm ? EDGE_FILLET : 0,
    edgeRampDeg: cx.borderMm ? r1((Math.atan(EDGE_SLOPE) * 180) / Math.PI) : 0,
    outerCornerRadiusMm: MOULD.edgeRadiusMm,
    widthFilterDiscMm: 2 * DISC,
    seed: cx.seed,
  }
}
