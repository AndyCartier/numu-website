import { outlineSignedDistance } from '../outline'
import type { Drawing, DrawStroke, SizeSpec } from '../types'

const symmetries = ['none', 'mirror', 'four', 'six'] as const
const modes = ['raise', 'carve', 'erase'] as const
const profiles = ['dome', 'plateau', 'groove'] as const
const MAX_BYTES = 6000
const MAX_STROKES = 120
const MAX_POINTS = 400

function integer(value: number, min: number, max: number) {
  if (!Number.isInteger(value) || value < min || value > max) throw new RangeError()
  return value
}

// Common fractions take one or two bytes. Preserve other brush values exactly.
export function packDrawing(drawing: Drawing, size: SizeSpec): string {
  const distance = outlineSignedDistance(size)
  const bytes: number[] = []
  function put(n: number) {
    if (n < 128) bytes.push(n)
    else bytes.push(128 | (n & 127), n >> 7)
  }
  function unit(n: number) {
    if (!Number.isFinite(n) || n < 0 || n > 1) throw new RangeError()
    const scaled = Math.round(n * 1000)
    if (scaled / 1000 === n) return put(scaled)
    put(1001)
    const value = new DataView(new ArrayBuffer(8))
    value.setFloat64(0, n)
    bytes.push(...new Uint8Array(value.buffer))
  }
  function delta(n: number) {
    put(n < 0 ? -2 * n - 1 : 2 * n)
  }

  if (typeof drawing.wrap !== 'boolean' || !Array.isArray(drawing.strokes)) throw new TypeError()
  put(integer(symmetries.indexOf(drawing.symmetry), 0, 3) + (drawing.wrap ? 4 : 0))
  unit(drawing.base)
  put(integer(drawing.strokes.length, 0, MAX_STROKES))
  for (const stroke of drawing.strokes) {
    put(integer(modes.indexOf(stroke.mode), 0, 2) * 3 + integer(profiles.indexOf(stroke.profile), 0, 2))
    put(integer(stroke.widthMm, 30, 120))
    unit(stroke.height)
    unit(stroke.soft)
    if (!Array.isArray(stroke.pts)) throw new TypeError()
    put(integer(stroke.pts.length, 1, MAX_POINTS))
    let x = 0, y = 0
    for (const pt of stroke.pts) {
      if (!Array.isArray(pt) || pt.length !== 2) throw new TypeError()
      if (!Number.isInteger(pt[0]) || !Number.isInteger(pt[1])) throw new RangeError()
      const u = pt[0] / 2, v = pt[1] / 2
      if (!Number.isInteger(u) || !Number.isInteger(v) || distance(u, v) > 1e-7) throw new RangeError()
      delta(u - x)
      delta(v - y)
      x = u
      y = v
    }
    if (bytes.length > MAX_BYTES) throw new RangeError()
  }
  return btoa(String.fromCharCode(...bytes)).replace(/=+$/, '')
}

export function unpackDrawing(value: unknown): Drawing {
  if (typeof value !== 'string' || value.length > MAX_BYTES * 4 / 3) throw new TypeError()
  const bytes = Uint8Array.from(atob(value), ch => ch.charCodeAt(0))
  let i = 0
  function get(max: number) {
    const n = bytes[i++]
    return integer(n < 128 ? n : (n & 127) + bytes[i++] * 128, 0, max)
  }
  function unit() {
    const n = get(1001)
    if (n < 1001) return n / 1000
    const v = new DataView(bytes.buffer).getFloat64(i)
    i += 8
    if (!Number.isFinite(v) || v < 0 || v > 1) throw new RangeError()
    return v
  }
  function delta() {
    const n = get(16383)
    return n % 2 ? -n - 1 : n
  }

  const flags = get(7), base = unit(), count = get(MAX_STROKES)
  const strokes: DrawStroke[] = []
  for (let j = 0; j < count; j++) {
    const style = get(8), widthMm = integer(get(120), 30, 120)
    const height = unit(), soft = unit(), length = integer(get(MAX_POINTS), 1, MAX_POINTS)
    const pts: DrawStroke['pts'] = []
    let x = 0, y = 0
    for (let k = 0; k < length; k++) {
      x += delta()
      y += delta()
      pts.push([x, y])
    }
    strokes.push({ mode: modes[Math.floor(style / 3)], profile: profiles[style % 3], widthMm, height, soft, pts })
  }
  if (i !== bytes.length) throw new RangeError()
  return { symmetry: symmetries[flags & 3], wrap: flags >= 4, base, strokes }
}

// Rebuild the allowed fields and check the same byte budget for server submissions.
export function sanitizeDrawing(raw: unknown, size: SizeSpec): Drawing | null {
  try {
    return unpackDrawing(packDrawing(raw as Drawing, size))
  } catch {
    return null
  }
}
