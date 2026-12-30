import { outlineSignedDistance } from '../outline'
import type { SizeSpec } from '../types'
import type { GeneratedId } from './ids'

type Point = [number, number]
type Rng = () => number
type Sample = (x: number, y: number) => number

const TAU = Math.PI * 2
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
const wrap = (d: number, w: number) => d - w * Math.round(d / w)
const mod = (i: number, n: number) => ((i % n) + n) % n

export const GENERATOR_DEFAULTS = {
  labyrinth: { size: 0.3, islands: 0, comb: 0 },
  weave: { size: 0.5, band: 0.8, flat: 0.3 },
  whirl: { arms: 0.5, twist: 0.6, offset: 0.3 },
  drops: { size: 0.3, drops: 0.34, fade: 0.3 },
  grain: { size: 0.6, knots: 0.5, wave: 0.4 },
  craters: { size: 0.6, crowd: 0.8, bowl: 0.6 },
  dunes: { size: 0.4, wind: 0.7, lean: 0.8 },
}

function rng(seed: number): Rng {
  let a = (seed * 2654435761) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function softNoise(r: Rng, w: number, m: number): Sample {
  const waves: [number, number, number, number][] = []
  for (let a = -m; a <= m; a++) {
    for (let b = 0; b <= m; b++) {
      if (a || b) waves.push([a * TAU / w, b * TAU / w, r() * TAU, 1 / Math.hypot(a, b)])
    }
  }
  const scale = Math.sqrt(waves.reduce((sum, wave) => sum + wave[3] ** 2, 0))
  return (x, y) => {
    let v = 0
    for (const [a, b, p, g] of waves) v += g * Math.sin(a * x + b * y + p)
    return v / scale
  }
}

function blur(src: Float32Array, n: number, sigma: number) {
  const radius = Math.ceil(sigma * 3)
  const weights = Array.from({ length: 2 * radius + 1 }, (_, i) => {
    const d = Math.abs(i - radius)
    return Math.exp(-(d * d) / (2 * sigma * sigma)) * clamp(3 * sigma + 1 - d, 0, 1)
  })
  const sum = weights.reduce((s, w) => s + w, 0)
  const indices = Int32Array.from({ length: n + 2 * radius }, (_, i) => mod(i - radius, n))
  const temp = new Float32Array(n * n)
  const out = new Float32Array(n * n)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      let v = 0
      for (let q = 0; q < weights.length; q++) v += weights[q] * src[j * n + indices[i + q]]
      temp[j * n + i] = v / sum
    }
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      let v = 0
      for (let q = 0; q < weights.length; q++) v += weights[q] * temp[indices[j + q] * n + i]
      out[j * n + i] = v / sum
    }
  }
  return out
}

function cubic(a: number, b: number, c: number, d: number, t: number) {
  return b + t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))) / 2
}

type Relief = { sample: Sample; featureMm: number }

// Only whole repeats meet at the edges. Crossfade adjacent counts between them.
function repeats(count: number, make: (n: number) => Relief): Relief {
  const n = Math.floor(count), t = count - n
  const a = make(n)
  if (!t) return a
  const b = make(n + 1)
  return {
    sample: (x, y) => lerp(a.sample(x, y), b.sample(x, y), t),
    featureMm: lerp(a.featureMm, b.featureMm, t),
  }
}

function labyrinth(w: number, r: Rng, p: Record<string, number>) {
  const n = clamp(Math.round(w / 4), 16, 192)
  const period = lerp(46, 85, p.size)
  const sigma = period / (w / n) / 7.2
  const bias = lerp(0, 0.22, p.islands)
  const grain = lerp(0, 0.5, p.comb)
  // Draw the same noise grid for every slider position.
  let a = Float32Array.from({ length: n * n }, () => r() - 0.5)
  const cycles = w / period, whole = Math.floor(cycles)
  const comb = Float32Array.from({ length: n }, (_, i) => {
    const angle = TAU * i / n
    return grain * 0.12 * lerp(Math.sin(whole * angle), Math.sin((whole + 1) * angle), cycles - whole)
  })
  for (let it = 0; it < 26; it++) {
    const u = blur(a, n, sigma)
    const v = blur(a, n, sigma * 1.6)
    for (let k = 0; k < a.length; k++) a[k] = Math.tanh(9 * (u[k] - v[k] + bias * 0.12) + comb[k % n])
  }
  a = blur(a, n, 1.2)
  const sample: Sample = (x, y) => {
    const gx = x * n / w, gy = y * n / w
    const i = Math.floor(gx), j = Math.floor(gy)
    const column = mod(i - 1, n), next = mod(i, n), after = mod(i + 1, n), last = mod(i + 2, n)
    const row = (k: number) => {
      const start = mod(k, n) * n
      return cubic(a[start + column], a[start + next], a[start + after], a[start + last], gx - i)
    }
    return smooth(-0.75, 0.75, cubic(row(j - 1), row(j), row(j + 1), row(j + 2), gy - j))
  }
  return { sample, featureMm: period / 2 }
}

function drops(w: number, h: number, r: Rng, p: Record<string, number>) {
  const period = lerp(36, 70, p.size)
  const count = 1 + p.drops * 3
  const sources = Array.from({ length: Math.ceil(count) }, (): Point => [w * lerp(0.12, 0.88, r()), h * lerp(0.12, 0.88, r())])
  const decay = lerp(1 / 10000, 1 / 190, p.fade)
  const sample: Sample = (x, y) => {
    let v = 0
    for (let i = 0; i < sources.length; i++) {
      const [a, b] = sources[i]
      const d = Math.sqrt((x - a) ** 2 + (y - b) ** 2 + 60)
      v += Math.cos(TAU * d / period) * Math.exp(-d * decay) * Math.min(1, count - i)
    }
    return v / Math.sqrt(count)
  }
  return { sample, featureMm: period / 2 }
}

function whirl(w: number, h: number, p: Record<string, number>) {
  return repeats(4 + 8 * p.arms, arms => {
    const twist = lerp(0.6, 2.6, p.twist) * arms / 2.2
    const ox = w * lerp(0.5, 0.22, p.offset), oy = h * lerp(0.5, 0.3, p.offset)
    const sample: Sample = (x, y) => {
      const radius = Math.hypot(x - ox, y - oy) + 1e-6
      const width = Math.PI * radius / Math.hypot(arms, twist)
      const phase = arms * Math.atan2(y - oy, x - ox) + twist * Math.log(radius / 50)
      return 0.5 + 0.5 * smooth(16, 60, width) * Math.sin(phase)
    }
    return { sample, featureMm: 40 }
  })
}

// Land on complete repeats at the starting position as well as both ends.
function repeatCount(fine: number, middle: number, broad: number, start: number, value: number) {
  const count = clamp(middle, broad + 1, fine - 1)
  return value < start ? lerp(fine, count, value / start) : lerp(count, broad, (value - start) / (1 - start))
}

function weave(w: number, p: Record<string, number>) {
  const broad = Math.max(1, Math.round(w / 160))
  const fine = Math.max(broad + 2, Math.round(w / 72))
  const count = repeatCount(fine, Math.round(w / 116), broad, GENERATOR_DEFAULTS.weave.size, p.size)
  return repeats(count, pairs => wovenBands(w, pairs * 2, p))
}

function wovenBands(w: number, count: number, p: Record<string, number>) {
  const period = w / count
  const halfBand = period * lerp(0.52, 0.8, p.band) / 2
  const exponent = lerp(0.5, 0.25, p.flat)
  const profile = (t: number) => Math.max(0, 1 - (t / halfBand) ** 2) ** exponent
  const sample: Sample = (x, y) => {
    const i = Math.floor(x / period), j = Math.floor(y / period)
    const u = x - (i + 0.5) * period, v = y - (j + 0.5) * period
    const order = (i + j) % 2 ? 1 : -1
    const horizontal = profile(v) * (0.55 + 0.45 * order * Math.cos(Math.PI * u / period))
    const vertical = profile(u) * (0.55 - 0.45 * order * Math.cos(Math.PI * v / period))
    return Math.max(horizontal, vertical)
  }
  return { sample, featureMm: period * 0.5 }
}

function dunes(w: number, r: Rng, p: Record<string, number>) {
  const count = Math.max(1, Math.round(w / 70))
  const f = softNoise(r, w, 2), g = softNoise(r, w, 3)
  const wind = lerp(0.2, 1.5, p.wind), lean = lerp(-0.55, 0.55, p.lean)
  const sample: Sample = (x, y) => {
    const q = TAU * (count * y + x) / w + wind * f(x, y)
    const ridge = 0.5 + 0.5 * Math.sin(q + lean * Math.sin(q))
    return ridge ** lerp(3, 0.7, p.size) * lerp(1, 0.35 + 0.65 * smooth(-0.9, 0.7, g(x, y)), p.wind)
  }
  return { sample, featureMm: w / count / 2.4 }
}

function grain(w: number, r: Rng, p: Record<string, number>) {
  const broad = Math.max(1, Math.round(w / 66))
  const fine = Math.max(broad + 2, Math.round(w / 38))
  const points: Point[] = []
  for (let i = 0; i < 3000 && points.length < 6; i++) {
    const x = r() * w, y = r() * w
    if (points.every(([a, b]) => Math.hypot(wrap(x - a, w), wrap(y - b, w)) > Math.min(115, w * 0.29))) points.push([x, y])
  }
  // Draw all knot parameters before the flow noise, even for hidden knots.
  const knots = points.map(([x, y], i) => {
    const radius = Math.min(w * 0.16, lerp(38, 58, r()))
    const weight = (r() < 0.5 ? -1 : 1) * clamp(p.knots * points.length - i, 0, 1)
    return { x, y, radius, weight }
  }).filter(k => k.weight)
  const noise = softNoise(r, w, 2)
  const flow = (x: number, y: number) => {
    let q = 0.7 * p.wave * noise(x, y)
    for (const knot of knots) {
      const dx = wrap(x - knot.x, w), dy = wrap(y - knot.y, w) * 0.62
      q += knot.weight * 1.25 * Math.exp(-(dx * dx + dy * dy) / (2 * knot.radius ** 2))
    }
    return q
  }
  const count = repeatCount(fine, Math.round(w / 54.8), broad, GENERATOR_DEFAULTS.grain.size, p.size)
  const whole = Math.floor(count)
  const sample: Sample = (x, y) => {
    const q = flow(x, y), dx = flow(x + 1, y) - q, dy = flow(x, y + 1) - q
    const stripe = (n: number) => {
      const period = 1 / (Math.hypot(dx + n / w, dy) + 1e-6)
      return 0.5 * Math.cos(TAU * (n * x / w + q)) * smooth(14, 48, period)
    }
    return lerp(stripe(whole), stripe(whole + 1), count - whole)
  }
  return { sample, featureMm: w / count / 2.4 }
}

function craters(w: number, r: Rng, p: Record<string, number>) {
  // Pack once at full size. Smaller bowls appear between the large ones as the crowd grows.
  const packed: [number, number, number][] = []
  const largest = clamp(w * 0.27, 24, 85)
  for (let i = 0; i < 2500; i++) {
    const radius = lerp(18, largest, (1 - i / 2500) ** 3), x = r() * w, y = r() * w
    if (packed.every(([a, b, s]) => Math.hypot(wrap(x - a, w), wrap(y - b, w)) > (radius + s) * 1.12)) packed.push([x, y, radius])
  }
  const big = lerp(0.48, 1, p.size) * largest
  const centers = packed.map(([a, b, s], i) => {
    const radius = lerp(16, big, (s - 18) / (largest - 18))
    const start = i / packed.length - 0.35
    const weight = i === 0 ? 1 : smooth(start, start + 0.35, p.crowd)
    return [a, b, radius, weight]
  })
  const sample: Sample = (x, y) => {
    let v = 0
    for (const [a, b, radius, weight] of centers) {
      const d = Math.hypot(wrap(x - a, w), wrap(y - b, w)) / radius
      if (d < 1.9) {
        const profile = d < 1 ? lerp(-1.1 * p.bowl - 0.1, 0.5, d ** 3) : 0.5 * (1 - smooth(1, 1.9, d))
        v += weight * radius / big * profile
      }
    }
    return v
  }
  return { sample, featureMm: 20 }
}

export function generatedField(id: GeneratedId, size: SizeSpec, seed: number, controls: Record<string, number>) {
  const w = size.widthMm, h = size.heightMm
  const r = rng(seed)
  const p = { ...GENERATOR_DEFAULTS[id], ...controls }
  const periodic = id !== 'whirl' && id !== 'drops'
  const { sample, featureMm } = id === 'labyrinth' ? labyrinth(w, r, p)
    : id === 'weave' ? weave(w, p)
    : id === 'whirl' ? whirl(w, h, p)
    : id === 'drops' ? drops(w, h, r, p)
    : id === 'grain' ? grain(w, r, p)
    : id === 'craters' ? craters(w, r, p)
    : dunes(w, r, p)
  const hex = size.outline === 'hexagon'
  const q = Math.sqrt(3) / 2
  const at: Sample = !periodic ? (x, y) => sample(x + w / 2, y + h / 2)
    : hex ? (x, y) => sample(x / q + w / 2, y - x / (2 * q) + w / 2)
    : (x, y) => sample(x + w / 2, y * w / h + w / 2)
  // Estimate the range once. Sampling the height later still uses the original field.
  const inside = outlineSignedDistance(size)
  const width = hex ? w / q : w
  const nx = clamp(Math.ceil(width / 4), 16, 96), ny = clamp(Math.ceil(h / 4), 16, 96)
  let low = Infinity, high = -Infinity
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = (i / nx - 0.5) * width, y = (j / ny - 0.5) * h
      if (inside(x, y) > 0) continue
      const value = at(x, y)
      low = Math.min(low, value)
      high = Math.max(high, value)
    }
  }
  const range = high - low || 1
  return { height: (x: number, y: number) => clamp((at(x, y) - low) / range, 0, 1), depthMm: Math.min(24.9, featureMm / 2) }
}
