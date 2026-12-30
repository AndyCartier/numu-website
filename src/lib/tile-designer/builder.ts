import { normSize } from './outline'
import type { SizeSpec } from './types'

export const grids = ['square', 'triangular', 'honeycomb', 'diamond', 'radial', 'spiral'] as const
export const shapes = ['dome', 'block', 'ring', 'petal', 'hexagon', 'disc'] as const
export const changes = ['size', 'height', 'offset'] as const
export const layers = ['none', 'add', 'cut', 'blend', 'max'] as const
export const ranges = { spacing: [60, 140], turn: [0, 90], size: [55, 105], height: [6, 18], amount: [0, 100] } as const
export type Slider = keyof typeof ranges
export type Recipe = Record<Slider, number> & {
  grid: typeof grids[number]
  shape: typeof shapes[number]
  change: (typeof changes[number])[]
  second: typeof layers[number]
}

export const starters: Record<string, Recipe> = {
  'Turning petals': { grid: 'triangular', shape: 'petal', change: ['height'], second: 'none', spacing: 82, turn: 18, size: 96, height: 16, amount: 72 },
  'Rings plus dots': { grid: 'square', shape: 'ring', change: [], second: 'add', spacing: 133, turn: 0, size: 100, height: 18, amount: 50 },
  'Dots into blocks': { grid: 'square', shape: 'dome', change: [], second: 'blend', spacing: 80, turn: 0, size: 95, height: 18, amount: 50 },
}
export const initialRecipe = starters['Turning petals']

export function surprise(random = Math.random): Recipe {
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]
  const value = (key: Slider) => {
    const [min, max] = ranges[key]
    return min + Math.floor(random() * (max - min + 1))
  }
  const first = pick(changes)
  const change = random() < 0.5 ? [first] : [first, pick(changes.filter(c => c !== first))]
  return {
    grid: pick(grids), shape: pick(shapes), change, second: pick(layers),
    spacing: value('spacing'), turn: value('turn'), size: value('size'), height: value('height'), amount: value('amount'),
  }
}

const { abs, min, max, cos, sin, sqrt, round, PI, hypot } = Math
const q = sqrt(3) / 2
const smooth = (v: number) => v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v)

type Matrix = [number, number, number, number]
function multiply([a, b, c, d]: Matrix, [e, f, g, h]: Matrix): Matrix {
  return [a * e + b * g, a * f + b * h, c * e + d * g, c * f + d * h]
}
function inverse([a, b, c, d]: Matrix): Matrix {
  const det = a * d - b * c
  return [d / det, -b / det, -c / det, a / det]
}

const basis: Record<Exclude<Recipe['grid'], 'spiral' | 'radial'>, Matrix> = {
  square: [1, 0, 0, 1],
  triangular: [1, 0.5, 0, q],
  honeycomb: [1.5, 0.75, 0, 1.5 * q],
  diamond: [0.6, 0.6, 1, -1],
}

// On a small face keep the full slider travel within the space available.
export function spacingFor(r: Recipe, size: SizeSpec) {
  const tile = normSize(size)
  const half = min(tile.widthMm, tile.heightMm) / 2
  const limit = r.grid === 'radial' || r.grid === 'spiral' ? (half - 12) / 1.55 : half
  const value = r.spacing
  const [low, high] = ranges.spacing
  if (limit >= high) return value
  const start = min(low, max(45, limit * 0.6))
  return start + (value - low) * (limit - start) / (high - low)
}

type Place = (x: number, y: number, s: number, angle: number, dx?: number, dy?: number) => void
function sites(r: Recipe, tile: SizeSpec, add: Place) {
  const { widthMm: w, heightMm: h } = tile
  const a = r.turn * PI / 180, s = spacingFor(r, tile)
  if (r.grid === 'radial' || r.grid === 'spiral') {
    const radius = min(w, h) / 2 - 12
    const point = (d: number, t: number) => add(d * cos(t), d * sin(t), s, t)
    if (r.grid === 'radial') {
      for (let i = 1; i * s <= radius - s * 0.5; i++) {
        const n = round(2 * PI * i)
        for (let j = 0; j < n; j++) point(i * s, a + 2 * PI * j / n)
      }
    } else {
      for (let i = 0; ; i++) {
        const d = s * 0.56 * sqrt(i + 0.3)
        if (d > radius - s * 0.42) break
        point(d, a + i * 2.399963)
      }
    }
    return
  }

  const ideal = multiply([s * cos(a), -s * sin(a), s * sin(a), s * cos(a)], basis[r.grid])
  const tileSteps: Matrix = tile.outline === 'hexagon' ? [w * q, 0, w / 2, w] : [w, 0, 0, h]
  // Whole grid steps between tiles, then solve for the actual cell.
  let steps = multiply(inverse(ideal), tileSteps).map(round) as Matrix
  if (steps[0] * steps[3] === steps[1] * steps[2]) steps = [2, 0, 0, 2]
  const [a1, a2, b1, b2] = multiply(tileSteps, inverse(steps))
  const honey = r.grid === 'honeycomb'
  const pitch = min(s * 1.15, hypot(a1, b1), hypot(a2, b2), hypot(a1 - a2, b1 - b2), hypot(a1 + a2, b1 + b2))
  const unit = honey ? min(pitch, hypot(a1 + a2, b1 + b2) / 3, hypot(2 * a1 - a2, 2 * b1 - b2) / 3,
    hypot(2 * a2 - a1, 2 * b2 - b1) / 3) : pitch
  const n = steps.reduce((sum, v) => sum + abs(v), 1)
  const [u, v, p, t] = inverse(steps)
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    if (u * i + v * j < -1e-8 || u * i + v * j >= 1 - 1e-8 ||
        p * i + t * j < -1e-8 || p * i + t * j >= 1 - 1e-8) continue
    const x = a1 * i + a2 * j, y = b1 * i + b2 * j
    add(x, y, unit, a, (a1 + a2) / 2, (b1 + b2) / 2)
    if (honey) add(x + (a1 + a2) / 3, y + (b1 + b2) / 3, unit, a + PI)
  }
}

function profile(shape: Recipe['shape'], x: number, y: number) {
  const rr = x * x + y * y
  if (rr >= 1.8) return 0
  switch (shape) {
    case 'dome': return rr >= 1 ? 0 : (1 - rr) ** 2
    case 'ring': return smooth(1 - abs(sqrt(rr) - 0.88) / 0.44)
    case 'block': return smooth((1 - sqrt(x ** 6 + y ** 6)) * 1.15)
    case 'disc': return smooth((1 - rr) * 1.6)
    case 'hexagon': return smooth((1 - max(abs(x), abs(y) * q + abs(x) / 2)) * 2)
    case 'petal': return smooth(1 - x * x - 2.6 * (y - 0.24 * x * x) ** 2)
  }
}

type Site = { x: number; y: number; c: number; s: number; height: number; shape: Recipe['shape']; second: boolean }

export function builderField(r: Recipe = initialRecipe, size: SizeSpec) {
  const tile = normSize(size)
  const { widthMm: w, heightMm: h } = tile
  const hex = tile.outline === 'hexagon'
  const tx = hex ? w * q : w, ty = hex ? w / 2 : 0
  const medallion = r.grid === 'radial' || r.grid === 'spiral'
  // Index only one repeat and the sites touching it.
  const span = medallion && hex ? w : tx
  const cols = Math.ceil(span / 48), rows = Math.ceil(h / 48)
  const bins: Site[][] = Array.from({ length: cols * rows }, () => [])
  const col = (x: number) => Math.floor((x / span + 0.5) * cols)
  const row = (y: number) => Math.floor((y / h + 0.5) * rows)
  function stamp(x: number, y: number, radius: number, angle: number, height: number, shape: Site['shape'], second: boolean) {
    const reach = 1.35 * radius
    const c = cos(angle) / radius, s = sin(angle) / radius
    const turn = medallion ? 0 : round(x / tx)
    x -= turn * tx
    y -= turn * ty
    for (let i = -1; i <= 1; i++) {
      const px = x + i * tx, py = y + i * ty
      for (let j = -1; j <= 1; j++) {
        if (medallion && (i || j)) continue
        const cy = medallion ? py : py + (j - round(py / h)) * h
        const site = { x: px, y: cy, c, s, height, shape, second }
        for (let b = max(0, row(cy - reach)); b <= min(rows - 1, row(cy + reach)); b++)
          for (let a = max(0, col(px - reach)); a <= min(cols - 1, col(px + reach)); a++) bins[b * cols + a].push(site)
      }
    }
  }

  sites(r, tile, (x, y, s, angle, dx = 0, dy = 0) => {
    const u = x / tx, v = (y - u * ty) / h
    const amount = r.amount / 100
    const wave = cos(2 * PI * (u + v) + 0.4)
    const scale = r.change.includes('size') ? 1 - amount * (1 - wave) * 0.21 : 1
    const z = r.change.includes('height') ? 1 - amount * (1 - cos(2 * PI * v)) * 0.34 : 1
    if (r.change.includes('offset')) x += s * wave * amount * 0.17
    const radius = s * r.size / 200 * scale
    stamp(x, y, radius, angle, z, r.shape, false)
    if (r.second === 'none') return
    const blend = r.second === 'blend', cut = r.second === 'cut'
    if (medallion) {
      dx = -0.42 * s * sin(angle)
      dy = 0.42 * s * cos(angle)
    }
    const offset = blend || cut ? 0 : r.second === 'max' ? 0.65 : 1
    const scaleB = blend ? 0.9 : cut ? 0.74 : r.second === 'max' ? 0.8 : 0.55
    const other = blend ? r.shape === 'block' ? 'dome' : 'block' : 'dome'
    stamp(x + offset * dx, y + offset * dy, radius * scaleB, angle, z, other, true)
  })

  function height(x: number, y: number) {
    const k = round(x / tx)
    x -= k * tx
    y -= k * ty
    y -= round(y / h) * h
    if (medallion && hex && abs(x) * q + abs(y) / 2 > w / 2) {
      x -= Math.sign(x) * tx
      y -= Math.sign(y) * ty
    }
    const edge = medallion ? smooth((min(w, h) / 2 - 12 - sqrt(x * x + y * y)) / 18) : 1
    if (!edge) return 0
    let a = 0, b = 0
    for (const o of bins[min(rows - 1, max(0, row(y))) * cols + min(cols - 1, max(0, col(x)))]) {
      const dx = x - o.x, dy = y - o.y
      const value = o.height * profile(o.shape, dx * o.c + dy * o.s, dy * o.c - dx * o.s)
      // A smooth union keeps overlapping shoulders free of intersection lines.
      if (o.second) b += (1 - b) * value
      else a += (1 - a) * value
    }
    switch (r.second) {
      case 'none': return edge * a
      case 'add': return edge * (a + (1 - a) * b)
      case 'cut': return edge * a * (1 - 0.78 * b)
      case 'blend': return edge * (a + (b - a) * smooth(0.5 - 0.5 * cos(2 * PI * x / tx)))
      case 'max': return edge * (a ** 6 + b ** 6 - (a * b) ** 6) ** (1 / 6)
    }
  }
  return { height, depthMm: r.height }
}
