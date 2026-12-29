import type { WallPlate } from './plate'

type RGB = [number, number, number]
type WallSamples = { n: number; r: Float32Array; g: Float32Array; b: Float32Array; lum: Float32Array }
type Direction = Pick<WallPlate['light'], 'azimuthDeg' | 'elevationDeg' | 'intensity' | 'ambient'>

const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x))
function median(values: number[]) {
  values.sort((a, b) => a - b)
  const i = values.length >> 1
  return values.length ? (values[i] + values[(values.length - 1) >> 1]) / 2 : 0
}

export const OVERHEAD: Direction = { azimuthDeg: 90, elevationDeg: 32, intensity: 0.7, ambient: 0.78 }

/** Estimate incident light in wall coordinates. Input samples are sRGB, rows run down the wall. */
export function photoLight(wall: WallSamples, aspect: number) {
  const { n, r, g, b, lum } = wall
  const usable: number[] = []
  for (let i = 0; i < lum.length; i++) {
    if (lum[i] > 0.085 && Math.max(r[i], g[i], b[i]) < 0.98) usable.push(i)
  }
  // Estimate the common cast independently of brightness. Discount strongly coloured paint.
  const ratios = [r, g, b].map(ch => usable.length ? median(usable.map(i => ch[i] / lum[i])) : 1)
  // The temperature conversion already pulls the cast halfway to neutral.
  // Trust a warm or cool cast more when green lies between red and blue.
  const [red, green, blue] = ratios
  const offAxis = Math.max(0, Math.min(red, blue) - green, green - Math.max(red, blue))
  const trust = clamp(1 - offAxis * 6, 0, 1) * clamp((1.65 - Math.abs(red - blue)) / 0.45, 0, 1)
  const colour = ratios.map(c => Math.max(0, 1 + trust * 1.6 * (c - 1))) as RGB
  const fallback = { light: OVERHEAD, confident: false, strength: 0, colour }
  if (usable.length < n * n * 0.32 || !Number.isFinite(aspect) || aspect <= 0) return fallback

  // Fit a plane with limited influence from dark objects and clipped lamps.
  const mid = median(usable.map(i => lum[i]))
  let sx = 0, sy = 0, sum = 0
  for (let i = 0; i < lum.length; i++) {
    const v = clamp(lum[i], mid * 0.65, mid * 1.6)
    sx += v * ((i % n + 0.5) / n - 0.5)
    sy += v * ((Math.floor(i / n) + 0.5) / n - 0.5)
    sum += v
  }
  const dx = 12 * sx / sum, dy = 12 * sy / sum
  const strength = Math.hypot(dx, dy)
  if (strength < 0.075) return fallback

  // A single hard boundary can tilt the plane. Require evidence of a
  // gradual change as well as a matching trend across half the wall.
  function trend(distance: number) {
    const horizontal: number[] = [], vertical: number[] = []
    for (const i of usable) {
      if (i % n + distance < n) horizontal.push(lum[i + distance] - lum[i])
      if (i + distance * n < lum.length) vertical.push(lum[i + distance * n] - lum[i])
    }
    const a = median(horizontal), b = median(vertical)
    const length = Math.hypot(a, b)
    return { magnitude: length * n / (mid * distance), alignment: (a * dx + b * dy) / (strength * length || 1) }
  }
  const near = trend(Math.max(1, Math.round(n / 5)))
  const far = trend(Math.round(n / 2))
  if (near.magnitude < 0.025 || near.alignment < -0.5 || far.magnitude < 0.055 || far.alignment < 0.55) return fallback
  // A brighter floor or a pale sofa often mimics uplighting. Require a
  // pronounced local gradient before lighting the relief from below.
  if (dy > 0.7 * strength && near.magnitude < 0.25) return fallback
  const weight = clamp((Math.min(strength, far.magnitude) - 0.075) / 0.65, 0, 1)
  // Limit contrast in strong light. The wall map already carries the exposure gradient.
  const key = Math.min(weight, 0.73)
  const light: Direction = {
    azimuthDeg: (Math.atan2(-dy, dx / aspect) * 180 / Math.PI + 360) % 360,
    elevationDeg: 36 - 19 * key,
    intensity: 0.75 + 0.65 * key,
    ambient: 0.66 - 0.32 * key,
  }
  return { light, confident: true, strength, colour }
}

/** Linear RGB, at constant luminance. Zero preserves the measured light exactly. */
export function adjustWarmth(illum: RGB, adjustment: number): RGB {
  if (!adjustment) return illum
  const t = clamp(adjustment, -1, 1)
  const [r, g, b] = illum
  const red = r * Math.exp(0.24 * t), blue = b * Math.exp(-0.4 * t)
  const level = 0.2126 * red + 0.7152 * g + 0.0722 * blue
  const k = level > 0 ? (0.2126 * r + 0.7152 * g + 0.0722 * b) / level : 1
  return [red * k, g * k, blue * k]
}
