/**
 * Reads the light, colour, softness and grain of the bare wall inside the quad.
 * Pure functions over ImageData-like input so they can be checked outside the browser.
 */
import type { LightSpec } from '@/lib/tile-designer/types'
import { kelvinToRgb } from '@/lib/tile-designer/plate'
import { applyH, type Mat3, type Pt, unitToQuad } from './homography'

export type PixelImage = { width: number; height: number; data: Uint8ClampedArray | Uint8Array }

export const GRID = 64

export type Rectified = { n: number; r: Float32Array; g: Float32Array; b: Float32Array; lum: Float32Array }

export type PhotoAnalysis = {
  light: LightSpec
  /** Colour temperature of the light, from the wall's colour. */
  colourK: number
  /** Multiplier map over the wall, n x n, mean about 1 (times an overall brightness factor). Row-major, top-left origin. */
  gain: Float32Array
  gainN: number
  /** Per channel tint, close to 1. */
  tint: [number, number, number]
  /** Grain amplitude (std of noise in 0..1 units). */
  grain: number
  /** Photo softness in pixels (0 = crisp). */
  blurPx: number
  /** Relative brightness change across the wall, 0 = even. */
  strength: number
  /** False when the wall is too even to tell where the light comes from. */
  confident: boolean
}

export const DEFAULT_LIGHT: LightSpec = {
  azimuthDeg: 125,
  elevationDeg: 32,
  color: '#fff6ea',
  intensity: 1,
  ambient: 0.35,
  ambientColor: '#f2eadc',
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

function px(img: PixelImage, x: number, y: number, o: number[]) {
  const w = img.width
  const h = img.height
  x = clamp(x - 0.5, 0, w - 1)
  y = clamp(y - 0.5, 0, h - 1)
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const x1 = Math.min(x0 + 1, w - 1)
  const y1 = Math.min(y0 + 1, h - 1)
  const fx = x - x0
  const fy = y - y0
  const d = img.data
  const i00 = (y0 * w + x0) * 4
  const i10 = (y0 * w + x1) * 4
  const i01 = (y1 * w + x0) * 4
  const i11 = (y1 * w + x1) * 4
  for (let c = 0; c < 3; c++) {
    const top = d[i00 + c] * (1 - fx) + d[i10 + c] * fx
    const bot = d[i01 + c] * (1 - fx) + d[i11 + c] * fx
    o[c] = (top * (1 - fy) + bot * fy) / 255
  }
}

/** Sample the quad on an n x n grid (each cell averaged over ss x ss points). Row 0 is the top of the wall. */
export function rectify(img: PixelImage, H: Mat3, n = GRID, ss = 4): Rectified {
  const r = new Float32Array(n * n)
  const g = new Float32Array(n * n)
  const b = new Float32Array(n * n)
  const lum = new Float32Array(n * n)
  const o = [0, 0, 0]
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      let sr = 0
      let sg = 0
      let sb = 0
      for (let a = 0; a < ss; a++) {
        for (let c = 0; c < ss; c++) {
          const [x, y] = applyH(H, (i + (c + 0.5) / ss) / n, (j + (a + 0.5) / ss) / n)
          px(img, x, y, o)
          sr += o[0]
          sg += o[1]
          sb += o[2]
        }
      }
      const k = 1 / (ss * ss)
      const idx = j * n + i
      r[idx] = sr * k
      g[idx] = sg * k
      b[idx] = sb * k
      lum[idx] = 0.2126 * r[idx] + 0.7152 * g[idx] + 0.0722 * b[idx]
    }
  }
  return { n, r, g, b, lum }
}

/** Separable box blur with clamped edges, repeated to approximate a gaussian. */
export function boxBlur(src: Float32Array, n: number, radius: number, passes = 3): Float32Array {
  let a = Float32Array.from(src)
  let t = new Float32Array(n * n)
  const w = radius * 2 + 1
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < n; y++) {
      let s = 0
      for (let k = -radius; k <= radius; k++) s += a[y * n + clamp(k, 0, n - 1)]
      for (let x = 0; x < n; x++) {
        t[y * n + x] = s / w
        s += a[y * n + clamp(x + radius + 1, 0, n - 1)] - a[y * n + clamp(x - radius, 0, n - 1)]
      }
    }
    for (let x = 0; x < n; x++) {
      let s = 0
      for (let k = -radius; k <= radius; k++) s += t[clamp(k, 0, n - 1) * n + x]
      for (let y = 0; y < n; y++) {
        a[y * n + x] = s / w
        s += t[clamp(y + radius + 1, 0, n - 1) * n + x] - t[clamp(y - radius, 0, n - 1) * n + x]
      }
    }
  }
  return a
}

/** Least squares plane L = a x + b y + c over centred coordinates in -0.5..0.5 (x right, y down). a, b are change per wall width / height. */
export function fitPlane(map: Float32Array, n: number): { a: number; b: number; mean: number } {
  let sx = 0
  let sy = 0
  let sxx = 0
  let syy = 0
  let sum = 0
  for (let j = 0; j < n; j++) {
    const y = (j + 0.5) / n - 0.5
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) / n - 0.5
      const v = map[j * n + i]
      sx += x * v
      sy += y * v
      sxx += x * x
      syy += y * y
      sum += v
    }
  }
  return { a: sx / sxx, b: sy / syy, mean: sum / (n * n) }
}

function hex(r: number, g: number, b: number) {
  const h = (v: number) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')
  return `#${h(r)}${h(g)}${h(b)}`
}

/** Light direction from the plane fit. Bright side = light side. azimuth 0 = from right, 90 = from above, 180 = from left. */
export function lightFromGradient(a: number, b: number, mean: number): { azimuthDeg: number; elevationDeg: number; strength: number; confident: boolean } {
  const strength = Math.hypot(a, b) / Math.max(mean, 0.05)
  const confident = strength > 0.04
  if (!confident) return { azimuthDeg: DEFAULT_LIGHT.azimuthDeg, elevationDeg: DEFAULT_LIGHT.elevationDeg, strength, confident }
  // Image y points down, the light vector's "up" is -b.
  let az = (Math.atan2(-b, a) * 180) / Math.PI
  if (az < 0) az += 360
  const el = clamp(34 - 40 * strength, 14, 34)
  return { azimuthDeg: az, elevationDeg: el, strength, confident }
}

/** Std of a small high-pass over points inside the quad. Approximates sensor noise plus the finest wall texture. */
export function estimateGrain(img: PixelImage, H: Mat3): number {
  const N = 150
  const w = img.width
  const h = img.height
  const d = img.data
  const L = (x: number, y: number) => {
    const i = (clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)) * 4
    return (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255
  }
  let s = 0
  let s2 = 0
  let cnt = 0
  for (let j = 1; j < N; j++) {
    for (let i = 1; i < N; i++) {
      const [fx, fy] = applyH(H, i / N, j / N)
      const x = Math.round(fx)
      const y = Math.round(fy)
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue
      const hp = L(x, y) - 0.25 * (L(x - 1, y) + L(x + 1, y) + L(x, y - 1) + L(x, y + 1))
      s += hp
      s2 += hp * hp
      cnt++
    }
  }
  if (cnt < 50) return 0.012
  const mean = s / cnt
  const std = Math.sqrt(Math.max(s2 / cnt - mean * mean, 0)) / Math.sqrt(1.25)
  return clamp(std, 0.004, 0.05)
}

/** Softness of the photo from how strong its sharpest edges are. Returns pixels of blur to apply to the tiles. */
export function estimateBlur(img: PixelImage): number {
  const w = img.width
  const h = img.height
  const d = img.data
  const bins = new Uint32Array(256)
  let total = 0
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w - 1; x++) {
      const i = (y * w + x) * 4
      const a = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
      const j = i + 4
      const b = 0.2126 * d[j] + 0.7152 * d[j + 1] + 0.0722 * d[j + 2]
      bins[Math.min(255, Math.round(Math.abs(a - b)))]++
      total++
    }
  }
  if (!total) return 0
  let acc = 0
  let p98 = 0
  for (let v = 255; v >= 0; v--) {
    acc += bins[v]
    if (acc >= total * 0.02) {
      p98 = v / 255
      break
    }
  }
  // 0.10 and above reads as crisp, 0.03 and below as soft.
  return clamp(((0.1 - p98) / 0.07) * 1.6, 0, 1.6)
}

/**
 * Inverse of kelvinToRgb: the temperature (2000 to 9000 K) whose normalised chroma is closest to the wall's.
 * The measured chroma is pulled halfway to neutral first, because a painted wall is not a coloured light.
 */
export function estimateColourK(rgb: [number, number, number]): number {
  const chroma = (c: [number, number, number]) => {
    const s = c[0] + c[1] + c[2] || 1
    return [c[0] / s, c[1] / s, c[2] / s]
  }
  const m = chroma(rgb)
  const t = [0.5 * m[0] + 0.5 / 3, 0.5 * m[1] + 0.5 / 3, 0.5 * m[2] + 0.5 / 3]
  let best = 6500
  let bestD = Infinity
  for (let k = 2000; k <= 9000; k += 50) {
    const c = chroma(kelvinToRgb(k))
    const d = (c[0] - t[0]) ** 2 + (c[1] - t[1]) ** 2 + (c[2] - t[2]) ** 2
    if (d < bestD) {
      bestD = d
      best = k
    }
  }
  return best
}

export function analyseWall(img: PixelImage, quad: Pt[]): PhotoAnalysis | null {
  const H = unitToQuad(quad)
  if (!H) return null
  const wall = rectify(img, H, GRID)
  const n = wall.n

  // Clip outliers (a switch, a shadow of a plant) to the 3rd..97th percentile before smoothing.
  const sorted = Float32Array.from(wall.lum).sort()
  const lo = sorted[Math.floor(n * n * 0.03)]
  const hi = sorted[Math.floor(n * n * 0.97)]
  const clipped = Float32Array.from(wall.lum, (v) => clamp(v, lo, hi))
  const blurred = boxBlur(clipped, n, Math.round(n / 8), 3)

  const plane = fitPlane(blurred, n)
  const dir = lightFromGradient(plane.a, plane.b, plane.mean)

  let mr = 0
  let mg = 0
  let mb = 0
  for (let i = 0; i < n * n; i++) {
    mr += wall.r[i]
    mg += wall.g[i]
    mb += wall.b[i]
  }
  mr /= n * n
  mg /= n * n
  mb /= n * n
  const ml = 0.2126 * mr + 0.7152 * mg + 0.0722 * mb
  const mx = Math.max(mr, mg, mb, 1e-3)

  // Light colour: the wall's cast, half strength, so a green wall does not turn the tiles green.
  const mix = (v: number) => 1 + 0.55 * (v / mx - 1)
  const color = hex(mix(mr), mix(mg), mix(mb))
  const amb = (v: number) => 0.92 * (1 + 0.55 * (v / mx - 1))
  const ambientColor = hex(amb(mr), amb(mg), amb(mb))
  const tintOf = (v: number) => clamp(1 + 0.5 * (v / Math.max(ml, 1e-3) - 1), 0.85, 1.15)
  const tint: [number, number, number] = [tintOf(mr), tintOf(mg), tintOf(mb)]

  const overall = clamp(Math.pow(ml / 0.55, 0.6), 0.6, 1.25)
  const gain = new Float32Array(n * n)
  const bm = plane.mean
  for (let i = 0; i < n * n; i++) gain[i] = clamp((blurred[i] / bm) * overall, 0.3, 1.95)

  const light: LightSpec = {
    azimuthDeg: dir.azimuthDeg,
    elevationDeg: dir.elevationDeg,
    color,
    intensity: 1,
    ambient: clamp(0.55 - dir.strength, 0.25, 0.5),
    ambientColor,
  }

  return {
    light,
    colourK: estimateColourK([mr, mg, mb]),
    gain,
    gainN: n,
    tint,
    grain: estimateGrain(img, H),
    blurPx: estimateBlur(img),
    strength: dir.strength,
    confident: dir.confident,
  }
}
