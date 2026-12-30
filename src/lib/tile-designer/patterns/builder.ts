import type { SizeSpec } from '../types'

type Matrix = [number, number, number, number]
type Point = [number, number]
type Lattice = [Matrix, [number, number, number][]]
type Sample = (x: number, y: number) => number

const { sin, cos, PI, hypot, max, min, abs, round, floor, ceil, sqrt, exp, log } = Math
const Q = sqrt(3) / 2
const TAU = 2 * PI
const TURN = PI / 2
const clamp = (v: number, a = 0, b = 1) => min(b, max(a, v))
function smooth(v: number) {
  const t = clamp(v)
  return t * t * (3 - 2 * t)
}
const mul = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
]
const det = (a: Matrix) => a[0] * a[3] - a[1] * a[2]
function inv(a: Matrix): Matrix {
  const d = det(a)
  return [a[3] / d, -a[1] / d, -a[2] / d, a[0] / d]
}
const ap = (a: Matrix, x: number, y: number): Point => [a[0] * x + a[1] * y, a[2] * x + a[3] * y]
const rot = (a: number): Matrix => [cos(a), -sin(a), sin(a), cos(a)]
const translations = (tile: SizeSpec): Matrix => tile.outline === 'hexagon'
  ? [tile.widthMm * Q, 0, tile.widthMm / 2, tile.widthMm]
  : [tile.widthMm, 0, 0, tile.heightMm]

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const LATTICES = {
  chain: [[1, 1 / 3, 0, 1], [[0, 0, 0]]],
  square: [[1, 0, 0, 1], [[0, 0, 0]]],
  brick: [[1, 0.5, 0, 0.5], [[0, 0, 0]]],
  triangular: [[1, 0.5, 0, Q], [[0, 0, 0]]],
  honeycomb: [[1.5, 0.75, 0, 1.5 * Q], [[0, 0, 0], [0.75, 0.433, PI]]],
  diamond: [[0.6, 0.6, 1, -1], [[0, 0, 0]]],
  herringbone: [[0.5, 1, 0.5, -1], [[0.5, 0.25, 0], [0.25, 1, TURN]]],
  basketweave: [[1, 1, 1, -1], [[0.5, 0.25, 0], [0.5, 0.75, 0], [1.25, 0.5, TURN], [1.75, 0.5, TURN]]],
  truchet: [[1, 0, 0, 1], [[0, 0, 0]]],
} satisfies Record<string, Lattice>

type LatticeId = keyof typeof LATTICES
type Grid = {
  type: LatticeId | 'scatter' | 'radial' | 'spiral'
  spacing: number
  angle?: number
  stretch?: number
  warp?: number
  seed?: number
  dx?: number
  dy?: number
}
type Site = { x: number; y: number; turn: number; transform: Matrix; random: number }
type Change = { to: 'size' | 'height' | 'turn'; amount: number } & (
  | { type: 'gradient'; axis: 'x' | 'y'; at?: number }
  | { type: 'wave'; nx?: number; ny?: number }
  | { type: 'random' }
  | { type: 'attractor'; x: number; y: number; radius: number }
)
type Layer = {
  grid: Grid
  shape: { type: keyof typeof SHAPES; size?: number; height?: number; turn?: number; soft?: number; width?: number }
  change?: Change[]
  invert?: boolean
  combine?: keyof typeof COMBINE
  strength?: number
}
export type Recipe = { depthMm?: number; layers: Layer[] }

function latticeId(type: Grid['type']): type is LatticeId {
  return Object.hasOwn(LATTICES, type)
}

function torus(dx: number, dy: number, t: Matrix) {
  const i = round(dx / t[0])
  if (t[2] === 0) return hypot(dx - i * t[0], dy - round(dy / t[3]) * t[3])
  let best = Infinity
  for (let k = i - 1; k <= i + 1; k++) {
    const y = dy - k * t[2]
    best = min(best, hypot(dx - k * t[0], y - round(y / t[3]) * t[3]))
  }
  return best
}

function sites(grid: Grid, tile: SizeSpec, t: Matrix, seed: number) {
  const spacing = grid.spacing
  const angle = (grid.angle ?? 0) * PI / 180
  const stretch = grid.stretch ?? 1
  const random = rng((grid.seed ?? 1) + seed - 1)
  const out: Site[] = []
  if (latticeId(grid.type)) {
    const [basis, points]: Lattice = LATTICES[grid.type]
    const ideal = mul(rot(angle), mul([spacing * stretch, 0, 0, spacing], basis))
    const [a, b, c, d] = mul(inv(ideal), t).map(round)
    const snapped: Matrix = abs(a * d - b * c) >= 1 ? [a, b, c, d] : [1, 0, 0, 1]
    const inverse = inv(snapped)
    const real = mul(mul(t, inverse), inv(basis))
    const transform = inv(real)
    const [m, n, p, q] = snapped
    for (let i = min(0, m) + min(0, n); i <= max(0, m) + max(0, n); i++) {
      for (let j = min(0, p) + min(0, q); j <= max(0, p) + max(0, q); j++) {
        const [u, v] = ap(inverse, i, j)
        if (u < -1e-9 || v < -1e-9 || u >= 1 - 1e-9 || v >= 1 - 1e-9) continue
        const flip = grid.type === 'truchet' && random() < 0.5 ? TURN : 0
        const [ox, oy] = ap(t, u, v)
        for (const [px, py, turn] of points) {
          const [x, y] = ap(real, px, py)
          out.push({ x: x + ox + (grid.dx ?? 0), y: y + oy + (grid.dy ?? 0), turn: turn + flip, transform, random: random() })
        }
      }
    }
    return out
  }

  const scale = 1 / spacing
  const transform = mul([scale, 0, 0, scale], rot(-angle))
  const add = (x: number, y: number, turn = 0) => out.push({ x, y, turn, transform, random: random() })
  const reach = min(tile.widthMm, tile.heightMm) / 2 - 14 - spacing * 0.4
  if (grid.type === 'radial') {
    for (let i = 1; i <= 2; i++) {
      const count = max(3, round(TAU * i / stretch))
      for (let j = 0; j < count; j++) {
        const phase = TAU * (j + (i - 1) / 2) / count + angle
        add(i * spacing * cos(phase), i * spacing * sin(phase), phase)
      }
    }
  } else if (grid.type === 'spiral') {
    for (let i = 0; ; i++) {
      const d = spacing * 0.56 * sqrt(i + 0.3)
      if (d > reach) break
      const phase = i * 2.399963 + angle
      add(d * cos(phase), d * sin(phase), phase)
    }
  } else {
    for (let i = 0; i < 6000; i++) {
      const [x, y] = ap(t, random(), random())
      if (out.every(site => torus(site.x - x, site.y - y, t) >= spacing * 0.86)) add(x, y, random() * PI)
    }
  }
  if (!out.length) add(0, 0, angle)
  return out
}

function box(x: number, y: number, a: number, b: number, radius: number) {
  const u = abs(x) - a + radius, v = abs(y) - b + radius
  return hypot(max(u, 0), max(v, 0)) + min(max(u, v), 0) - radius
}

const flat = (distance: number, shoulder: number) => smooth(-distance / shoulder)
const SHAPES = {
  dome: (x, y, z) => smooth(1 - (hypot(x, y) / (0.5 * z)) ** 2),
  disc: (x, y, z) => flat(hypot(x, y) - 0.5 * z, 0.16),
  brick: (x, y, z, soft) => {
    const shoulder = z * (0.06 + 0.12 * soft)
    return flat(box(x, y, 0.5 * z, 0.25 * z, shoulder), shoulder)
  },
  block: (x, y, z, soft) => {
    const shoulder = z * (0.06 + 0.12 * soft)
    return flat(box(x, y, 0.5 * z, 0.5 * z, shoulder), shoulder)
  },
  diamond: (x, y, z) => flat((abs(x) + abs(y) * 0.6 - 0.5 * z) * 0.8, 0.2),
  ring: (x, y, z, width) => {
    // Keep the band the same width around the long and short axes.
    const aspect = 1.95
    const r = hypot(x, y * aspect)
    const distance = (r - 0.5 * z) * max(0.01, r) / max(0.01, hypot(x, y * aspect ** 2))
    const band = smooth((0.13 + 0.06 * width - abs(distance)) / 0.105)
    return band * (0.72 + 0.28 * Math.tanh(18 * x * y))
  },
  petal: (x, y, z) => smooth(1 - (x / (0.48 * z)) ** 2 - (y / (0.34 * z)) ** 2),
  hexagon: (x, y, z) => flat(max(abs(y) * Q + abs(x) * 0.5, abs(x)) - 0.47 * z, 0.15),
  cross: (x, y, z, width) => {
    const r = z * (0.122 + 0.086 * width)
    const a = flat(box(x, y, 0.5 * z, r, r * 0.47), r * 0.5)
    const b = flat(box(y, x, 0.5 * z, r, r * 0.47), r * 0.5)
    return max(a, b) * (1 - 0.22 * smooth(1 - hypot(x, y) / (2 * r)))
  },
  arcs: (x, y) => {
    if (abs(x) > 0.5 || abs(y) > 0.5) return 0
    const d = min(abs(hypot(x - 0.5, y - 0.5) - 0.5), abs(hypot(x + 0.5, y + 0.5) - 0.5)) / 0.2
    return max(0, 1 - d * d) ** 1.2
  },
} satisfies Record<string, (x: number, y: number, z: number, amount: number) => number>

function change(m: Change, site: Site, tile: SizeSpec, t: Matrix, ti: Matrix) {
  const [u, v] = ap(ti, site.x, site.y)
  switch (m.type) {
    case 'gradient': return -cos(TAU * ((m.axis === 'y' ? v : u) - (m.at ?? 0)))
    case 'wave': return sin(TAU * ((m.nx ?? 1) * u + (m.ny ?? 1) * v))
    case 'random': return site.random * 2 - 1
    case 'attractor': return 1 - 2 * smooth(torus(site.x - m.x * tile.widthMm, site.y - m.y * tile.heightMm, t) / (m.radius * min(tile.widthMm, tile.heightMm)))
  }
}

function layer(l: Layer, tile: SizeSpec, t: Matrix, ti: Matrix, seed: number): Sample {
  const radial = l.grid.type === 'radial'
  const warp = l.grid.warp ?? 0
  const halfWidth = t[0] / 2 + abs(warp)
  const halfHeight = (t[2] + t[3]) / 2 + abs(warp)
  const bucket = l.grid.spacing
  const columns = ceil(2 * halfWidth / bucket) + 1
  const rows = ceil(2 * halfHeight / bucket) + 1
  const bins: { x: number; y: number; transform: Matrix; size: number; height: number }[][] =
    Array.from({ length: columns * rows }, () => [])
  const col = (x: number) => floor((x + halfWidth) / bucket)
  const row = (y: number) => floor((y + halfHeight) / bucket)

  for (const site of sites(l.grid, tile, t, seed)) {
    let size = l.shape.size ?? 0.85, height = l.shape.height ?? 1
    let turn = site.turn + (l.shape.turn ?? 0) * PI / 180
    for (const m of l.change ?? []) {
      const c = change(m, site, tile, t, ti) * m.amount
      if (m.to === 'size') size *= 1 + c
      else if (m.to === 'height') height *= clamp(1 - m.amount * 0.5 + c * 0.5)
      else turn += c * TURN
    }
    size = clamp(size, 0.35, 1.6)
    const transform = mul(rot(-turn), site.transform)
    const [a, b, c, d] = inv(transform)
    // All profiles fit within a radius of 1.5 in shape coordinates.
    const rx = 1.5 * hypot(a, b), ry = 1.5 * hypot(c, d)
    const i0 = ceil((-halfWidth - rx - site.x) / t[0]), i1 = floor((halfWidth + rx - site.x) / t[0])
    for (let i = i0; i <= i1; i++) {
      if (radial && i) continue
      const x = site.x + t[0] * i, y0 = site.y + t[2] * i
      const j0 = ceil((-halfHeight - ry - y0) / t[3]), j1 = floor((halfHeight + ry - y0) / t[3])
      for (let j = j0; j <= j1; j++) {
        if (radial && j) continue
        const y = y0 + t[3] * j
        const motif = { x, y, transform, size, height }
        for (let by = max(0, row(y - ry)); by <= min(rows - 1, row(y + ry)); by++) {
          for (let bx = max(0, col(x - rx)); bx <= min(columns - 1, col(x + rx)); bx++) bins[by * columns + bx].push(motif)
        }
      }
    }
  }
  const profile = SHAPES[l.shape.type]
  const arcs = l.shape.type === 'arcs'
  const k = l.shape.type === 'ring' ? 8 : 14
  return (x, y) => {
    const [u, v] = ap(ti, x, y)
    // Use the nearest period so the same motifs can be sampled outside the tile.
    if (!radial) {
      x -= t[0] * round(u)
      y -= t[2] * round(u) + t[3] * round(v)
    }
    if (warp) {
      x += warp * sin(TAU * v)
      y += warp * sin(TAU * u)
    }
    let sum = 1, peak = 0
    const motifs = bins[clamp(row(y), 0, rows - 1) * columns + clamp(col(x), 0, columns - 1)]
    for (const motif of motifs) {
      const dx = x - motif.x, dy = y - motif.y
      const [a, b, c, d] = motif.transform
      const h = motif.height * profile(a * dx + b * dy, c * dx + d * dy, motif.size, l.shape.soft ?? l.shape.width ?? 0.5)
      if (arcs) peak = max(peak, h)
      else if (h > 1e-6) sum += exp(k * h) - 1
    }
    const height = arcs ? peak : clamp(log(sum) / k)
    return l.invert ? 1 - height : height
  }
}

function smax(a: number, b: number, k = 0.12) {
  const h = max(k - abs(a - b), 0) / k
  return max(a, b) + h * h * k / 4
}
const COMBINE = {
  max: (a, b) => smax(a, b),
  add: (a, b) => (a + b) / 2,
  cut: (a, b) => max(0, -smax(-a, -(1 - b))),
  blend: (a, b, mix) => a + (b - a) * mix,
} satisfies Record<string, (a: number, b: number, mix: number) => number>

export function recipeField(recipe: Recipe, tile: SizeSpec, seed: number) {
  const t = translations(tile), ti = inv(t)
  const layers = recipe.layers.map(l => layer(l, tile, t, ti, seed))
  const height: Sample = (x, y) => {
    let h = layers[0](x, y)
    for (let i = 1; i < layers.length; i++) {
      const l = recipe.layers[i]
      const combine = COMBINE[l.combine ?? 'max']
      const mix = smooth(0.5 - 0.5 * cos(TAU * (ti[0] * x + ti[1] * y)))
      h = combine(h, layers[i](x, y) * (l.strength ?? 1), mix)
    }
    return clamp(h)
  }
  return { height, depthMm: min(25, recipe.depthMm ?? 18) }
}

// Measure the distance to a repeating sine curve in millimetres.
export function riverField(tile: SizeSpec, p: Record<string, number>) {
  const alongX = tile.widthMm > tile.heightMm
  const [width, , shift, heightMm] = translations(tile)
  const w = alongX ? heightMm : width, h = alongX ? width : heightMm
  const span = min(w, h)
  const radius = span * (0.105 + 0.13 * p.width)
  const amplitude = (radius - w / 2) * (0.25 + 0.68 * p.bend)
  const frequency = TAU / h
  const height: Sample = (x, y) => {
    if (alongX) [x, y] = [y, x]
    y += h / 4
    const column = round(x / w)
    x -= column * w
    y -= column * shift
    if (abs(x) > abs(amplitude) + radius) return 0
    let best = radius * radius, offset = 0
    // Only the section within one radius can contribute to this sample.
    for (let i = -10; i <= 10; i++) {
      const dy = i * radius / 10
      const dx = x - amplitude * sin(frequency * (y + dy))
      const d = dx * dx + dy * dy
      if (d < best) {
        best = d
        offset = dy
      }
    }
    if (best >= radius * radius) return 0
    // Refine the closest point between samples for a smooth crest.
    for (let i = 0; i < 3; i++) {
      const phase = frequency * (y + offset)
      const centre = amplitude * sin(phase)
      const slope = amplitude * frequency * cos(phase)
      const dx = x - centre
      const curvature = 1 + slope * slope + dx * centre * frequency * frequency
      if (curvature <= 0) break
      offset -= (offset - dx * slope) / curvature
      const delta = x - amplitude * sin(frequency * (y + offset))
      best = min(best, delta * delta + offset * offset)
    }
    return (1 - best / (radius * radius)) ** 2
  }
  return { height, depthMm: min(24, radius * 0.53) }
}
