/**
 * Tile designer: which finish goes on which tile of the wall.
 * Pure and deterministic: the same WallSpec and WallLayout always give the same map.
 * Keys of the map are "col,row" of the layout, matching WallCell. WallSpec.overrides are keyed from the
 * middle of the wall instead (layout.ts handMap) and are translated to this layout here.
 */
import { handMap } from './layout'
import type { FinishId, FinishMix, WallCell, WallLayout, WallSpec } from './types'

export const FINISH_ORDER: FinishId[] = ['ivory', 'rust', 'dark']

export function cellKey(col: number, row: number): string {
  return `${col},${row}`
}

export function nextFinish(f: FinishId): FinishId {
  const i = FINISH_ORDER.indexOf(f)
  return FINISH_ORDER[(i + 1) % FINISH_ORDER.length]
}

export function defaultWall(): WallSpec {
  return {
    arrangement: 'single',
    finish: 'ivory',
    checker: ['ivory', 'rust'],
    mix: { ivory: 6, rust: 3, dark: 1 },
    driftDirection: 'horizontal',
    shuffleSeed: 1,
    jointMm: 3,
    overrides: {},
  }
}

export function countFinishes(map: Record<string, FinishId>): FinishMix {
  const out: FinishMix = { ivory: 0, rust: 0, dark: 0 }
  for (const k in map) {
    const f = map[k]
    if (f in out) out[f] += 1
  }
  return out
}

/** Small seeded PRNG (mulberry32). */
function rng(seed: number): () => number {
  let a = (Math.floor(seed) ^ 0x6d2b79f5) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Stagger detection: hexagon and offset layouts get a 2-colour alternation that suits them. */
function staggerOf(cells: WallCell[]): 'columns' | 'rows' | 'none' {
  const byRow = new Map<number, number>()
  const byCol = new Map<number, number>()
  let colsStaggered = false
  let rowsStaggered = false
  for (const c of cells) {
    const ry = byRow.get(c.row)
    if (ry === undefined) byRow.set(c.row, c.y)
    else if (Math.abs(ry - c.y) > 0.5) colsStaggered = true
    const cx = byCol.get(c.col)
    if (cx === undefined) byCol.set(c.col, c.x)
    else if (Math.abs(cx - c.x) > 0.5) rowsStaggered = true
  }
  if (colsStaggered) return 'columns'
  if (rowsStaggered) return 'rows'
  return 'none'
}

function checkerMap(wall: WallSpec, layout: WallLayout): Record<string, FinishId> {
  const [a, b] = wall.checker
  const out: Record<string, FinishId> = {}
  const st = staggerOf(layout.cells)
  for (const c of layout.cells) {
    // Grids: true checker. Staggered (hex) layouts: alternate across the stagger, which gives zigzag bands
    // where every tile meets the other finish on four of its six sides (the best two colours can do).
    const parity = st === 'columns' ? c.row : st === 'rows' ? c.col : c.col + c.row
    out[cellKey(c.col, c.row)] = ((parity % 2) + 2) % 2 === 0 ? a : b
  }
  return out
}

/** Exact counts per finish from relative amounts (largest remainder). */
function quotas(mix: FinishMix, n: number): Record<FinishId, number> {
  const w = FINISH_ORDER.map((f) => Math.max(0, Number.isFinite(mix[f]) ? mix[f] : 0))
  let total = w.reduce((s, v) => s + v, 0)
  if (total <= 0) {
    w[0] = 1
    total = 1
  }
  const raw = w.map((v) => (v / total) * n)
  const q = raw.map((v) => Math.floor(v))
  let left = n - q.reduce((s, v) => s + v, 0)
  const order = raw.map((v, i) => ({ i, r: v - Math.floor(v) })).sort((x, y) => y.r - x.r || x.i - y.i)
  for (let k = 0; left > 0 && k < order.length; k++, left--) q[order[k].i] += 1
  return { ivory: q[0], rust: q[1], dark: q[2] }
}

const neighbourCache = new WeakMap<WallCell[], number[][]>()

/** Neighbour lists by distance (centres closer than ~1.6 tile pitches). */
export function neighbours(cells: WallCell[]): number[][] {
  const cached = neighbourCache.get(cells)
  if (cached) return cached

  // Consecutive centres give an upper bound for the first grid.
  let pitch = Infinity
  const measure = (i: number, j: number) => {
    const d = Math.hypot(cells[i].x - cells[j].x, cells[i].y - cells[j].y)
    if (d > 0.5 && d < pitch) pitch = d
  }
  for (let i = 1; i < cells.length; i++) measure(i - 1, i)
  nearby(cells, pitch, (i, j) => {
    if (j > i) measure(i, j)
  })

  const lists = cells.map((): number[] => [])
  const r = pitch * 1.6
  if (Number.isFinite(r)) nearby(cells, r, (i, j) => {
    if (Math.hypot(cells[i].x - cells[j].x, cells[i].y - cells[j].y) <= r) lists[i].push(j)
  })
  neighbourCache.set(cells, lists)
  return lists
}

function nearby(cells: WallCell[], r: number, visit: (i: number, j: number) => void) {
  const buckets = new Map<string, number[]>()
  const bk = (x: number, y: number) => `${Math.floor(x / r)},${Math.floor(y / r)}`
  cells.forEach((c, i) => {
    const k = bk(c.x, c.y)
    const arr = buckets.get(k)
    if (arr) arr.push(i)
    else buckets.set(k, [i])
  })
  cells.forEach((c, i) => {
    const bx = Math.floor(c.x / r)
    const by = Math.floor(c.y / r)
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const arr = buckets.get(`${bx + dx},${by + dy}`)
        if (!arr) continue
        for (const j of arr) if (j !== i) visit(i, j)
      }
    }
  })
}

function scatterMap(wall: WallSpec, layout: WallLayout): Record<string, FinishId> {
  const cells = layout.cells
  const n = cells.length
  const out: Record<string, FinishId> = {}
  if (n === 0) return out
  const left = quotas(wall.mix, n)
  const rand = rng(wall.shuffleSeed * 2654435761 + 17)
  const nb = neighbours(cells)
  // Deal in a shuffled order. Each tile takes the finish with the best balance of
  // "still owed" (keeps the mix exact) and "not already beside me" (avoids clumps).
  const order = cells.map((_, i) => i)
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    const t = order[i]
    order[i] = order[j]
    order[j] = t
  }
  const assigned: (FinishId | null)[] = new Array(n).fill(null)
  let remaining = n
  for (const idx of order) {
    const nbs = nb[idx]
    let best: FinishId | null = null
    let bestScore = -Infinity
    for (const f of FINISH_ORDER) {
      if (left[f] <= 0) continue
      let same = 0
      let seen = 0
      for (const j of nbs) {
        const a = assigned[j]
        if (a === null) continue
        seen++
        if (a === f) same++
      }
      const owed = left[f] / remaining
      const share = seen > 0 ? same / seen : 0
      const score = owed - 0.9 * share * (1 - owed * 0.5) + (rand() - 0.5) * 0.18
      if (score > bestScore) {
        bestScore = score
        best = f
      }
    }
    const f = best ?? 'ivory'
    assigned[idx] = f
    left[f] -= 1
    remaining -= 1
    out[cellKey(cells[idx].col, cells[idx].row)] = f
  }
  return out
}

/** Drift: the finish per tile and the smooth level (0 White, 1 Orange, 2 Brown) it was taken from. */
function driftMap(wall: WallSpec, layout: WallLayout, levels?: Record<string, number>): Record<string, FinishId> {
  const out: Record<string, FinishId> = {}
  const W = Math.max(1, layout.wallWidthMm)
  const H = Math.max(1, layout.wallHeightMm)
  const rand = rng(wall.shuffleSeed * 40503 + 7)
  const phaseA = rand()
  const phaseB = rand() * 6.283
  // R2 low-discrepancy dither thresholds: evenly spread, no clumps, no visible pattern.
  const a1 = 0.7548776662466927
  const a2 = 0.5698402909980532
  for (const c of layout.cells) {
    const u = Math.min(1, Math.max(0, c.x / W))
    const v = Math.min(1, Math.max(0, c.y / H))
    let t: number
    let across: number
    if (wall.driftDirection === 'vertical') {
      // Pale at the top, deepest at the floor.
      t = 1 - v
      across = u
    } else if (wall.driftDirection === 'diagonal') {
      t = (u + (1 - v)) / 2
      across = (u - (1 - v) + 1) / 2
    } else {
      t = u
      across = v
    }
    // Gentle meander so the transitions are not straight lines.
    t += 0.06 * Math.sin(across * 5.1 + phaseB) + 0.035 * Math.sin(across * 11.3 + phaseB * 1.7)
    // 0..2 with short plateaus of each pure finish, soft ramps between.
    const s = Math.min(2, Math.max(0, t * 2))
    const base = Math.min(1, Math.floor(s))
    const fr = s - base
    const ramp = fr <= 0.15 ? 0 : fr >= 0.85 ? 1 : (fr - 0.15) / 0.7
    const level = base + ramp
    const th = (((c.col * a1 + c.row * a2 + phaseA) % 1) + 1) % 1
    const lv = Math.min(2, Math.max(0, Math.floor(level + th)))
    out[cellKey(c.col, c.row)] = FINISH_ORDER[lv]
    if (levels) levels[cellKey(c.col, c.row)] = s
  }
  return out
}

export function assignFinishes(wall: WallSpec, layout: WallLayout): Record<string, FinishId> {
  let out: Record<string, FinishId>
  switch (wall.arrangement) {
    case 'checker':
      out = checkerMap(wall, layout)
      break
    case 'scatter':
      out = scatterMap(wall, layout)
      break
    case 'drift':
      out = driftMap(wall, layout)
      break
    case 'single':
    default:
      out = {}
      for (const c of layout.cells) out[cellKey(c.col, c.row)] = wall.finish
  }
  // Hand-set tiles, placed from the middle of this wall. Those that fall off a smaller wall are not shown here
  // but stay in the design, so they come back on a larger one.
  const hand = handMap(layout)
  if (hand) {
    for (const k in wall.overrides) {
      const at = hand.cellKey(k)
      if (at !== null && at in out) out[at] = wall.overrides[k]
    }
  }
  return out
}

/**
 * How far each tile has grown, for the shader: White 0 to .5, Orange .5 to 1.5, Brown 1.5 to 2.5, with 0, 1 and 2
 * the plain finishes. The whole part always belongs to the finish in `map`; only the age within it moves.
 * Drift ages along its direction, mixed walls lean towards their neighbours, and every tile has its own jitter.
 */
export function finishStages(wall: WallSpec, layout: WallLayout, map: Record<string, FinishId>): Record<string, number> {
  const out: Record<string, number> = {}
  const levels: Record<string, number> = {}
  if (wall.arrangement === 'drift') driftMap(wall, layout, levels)
  const mixed = wall.arrangement === 'checker' || wall.arrangement === 'scatter'
  const nb = mixed ? neighbours(layout.cells) : null
  const levelOf = (c: WallCell) => Math.max(0, FINISH_ORDER.indexOf(map[cellKey(c.col, c.row)]))
  layout.cells.forEach((c, i) => {
    const k = cellKey(c.col, c.row)
    const own = levelOf(c)
    const jitter = rng(wall.shuffleSeed * 7919 + c.col * 613 + c.row * 104729 + 3)() - 0.5
    let stage: number
    if (wall.arrangement === 'drift') stage = levels[k] * 1.25 - 0.25 + jitter * 0.16
    else {
      let lean = 0
      if (nb && nb[i].length) lean = nb[i].reduce((s, j) => s + levelOf(layout.cells[j]) - own, 0) / nb[i].length
      stage = own === 0 ? (mixed ? Math.max(0, lean * 0.3 + jitter * 0.1) : 0) : own + Math.max(-0.3, Math.min(0.3, lean * 0.3)) + jitter * 0.24
    }
    const lo = own === 0 ? 0 : own - 0.48
    out[k] = Math.min(own + (own === 0 ? 0.46 : 0.48), Math.max(lo, stage))
  })
  return out
}

/**
 * The one tone that stands for a wall when a single tile is shown (the close-up, the specimen card):
 * All one its finish, Checker its first tone, Scatter the tone with the most (White when all are none),
 * Drift White, where it starts.
 */
export function representativeFinish(wall: WallSpec): FinishId {
  if (wall.arrangement === 'checker') return wall.checker[0]
  if (wall.arrangement === 'scatter') {
    let best: FinishId = 'ivory'
    let most = 0
    for (const f of FINISH_ORDER) {
      const v = Number.isFinite(wall.mix[f]) ? wall.mix[f] : 0
      if (v > most) { most = v; best = f }
    }
    return best
  }
  if (wall.arrangement === 'drift') return 'ivory'
  return wall.finish
}
