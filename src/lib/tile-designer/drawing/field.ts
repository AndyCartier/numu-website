import { normSize, tileBounds } from '../outline'
import type { Drawing, DrawStroke, SizeSpec } from '../types'
import { smoothPoints } from './simplify'

type Field = { height: (x: number, y: number) => number; depthMm: number }
const plain: Field = { height: () => 0, depthMm: 18 }
const clamp = (x: number) => Math.max(0, Math.min(1, x))
const ease = (x: number) => x * x * (3 - 2 * x)

function join(a: number, b: number, softness: number) {
  // Fade the blend continuously at the base and the height limit.
  const k = (1.28 + 5.12 * softness) * a * b * (1 - a) * (1 - b)
  const overlap = k - Math.abs(a - b)
  return Math.max(a, b) + (overlap > 0 ? overlap * overlap / (4 * k) : 0)
}

function raster(size: SizeSpec, drawing: Drawing, pitch: number) {
  const { symmetry, wrap, base } = drawing
  const bounds = tileBounds(size)
  const stagger = wrap && size.outline === 'hexagon'
  // One period, or the full face and the padding used by the mould filters.
  const w = wrap ? size.widthMm * (stagger ? Math.sqrt(3) / 2 : 1) : bounds.widthMm + 128
  const h = size.heightMm + (wrap ? 0 : 128)
  const nx = Math.ceil(w / (2 * pitch)) * 2, ny = Math.ceil(h / (2 * pitch)) * 2
  const sx = w / nx, sy = h / ny, stride = nx + 1
  const distance = new Float32Array(stride * (ny + 1)).fill(Infinity)
  const touched = new Uint32Array(distance.length)
  let count = 0

  // Scan only rows and columns within reach of this segment.
  function capsule(ax: number, ay: number, bx: number, by: number, r: number) {
    const dx = bx - ax, dy = by - ay
    const inv = 1 / (dx * dx + dy * dy || 1)
    const j0 = Math.max(0, Math.ceil((Math.min(ay, by) - r) / sy + ny / 2))
    const j1 = Math.min(ny, Math.floor((Math.max(ay, by) + r) / sy + ny / 2))
    for (let j = j0; j <= j1; j++) {
      const y = (j - ny / 2) * sy - ay
      const x0 = dy ? dx * clamp((y - r) / dy) : 0
      const x1 = dy ? dx * clamp((y + r) / dy) : dx
      const i0 = Math.max(0, Math.ceil((ax + Math.min(x0, x1) - r) / sx + nx / 2))
      const i1 = Math.min(nx, Math.floor((ax + Math.max(x0, x1) + r) / sx + nx / 2))
      for (let i = i0; i <= i1; i++) {
        const x = (i - nx / 2) * sx - ax
        const t = clamp((x * dx + y * dy) * inv)
        const d = (x - t * dx) ** 2 + (y - t * dy) ** 2
        const k = j * stride + i
        if (d >= r * r || d >= distance[k]) continue
        if (distance[k] === Infinity) touched[count++] = k
        distance[k] = d
      }
    }
  }

  function paint(data: Float32Array, stroke: DrawStroke) {
    const pts = smoothPoints(stroke.pts)
    if (!pts.length || !stroke.height) return
    const r = stroke.widthMm / 2
    const copies = symmetry === 'six' ? 6 : symmetry === 'four' ? 4 : symmetry === 'mirror' ? 2 : 1
    for (let n = 0; n < copies; n++) {
      const angle = 2 * Math.PI * n / copies
      const c = Math.cos(angle), s = Math.sin(angle)
      let ax = 0, ay = 0
      for (let i = 0; i < pts.length; i++) {
        const [x, y] = pts[i]
        const bx = c * x - s * y, by = symmetry === 'mirror' ? y : s * x + c * y
        if (i === 0) {
          ax = bx
          ay = by
          if (pts.length > 1) continue
        }
        if (i > 1 && ax === bx && ay === by) continue
        if (!wrap) capsule(ax, ay, bx, by, r)
        else {
          const left = Math.ceil((-w / 2 - r - Math.max(ax, bx)) / w)
          const right = Math.floor((w / 2 + r - Math.min(ax, bx)) / w)
          for (let col = left; col <= right; col++) {
            const offset = stagger ? (col % 2) * h / 2 : 0
            const lo = Math.ceil((-h / 2 - r - Math.max(ay, by) - offset) / h)
            const hi = Math.floor((h / 2 + r - Math.min(ay, by) - offset) / h)
            for (let row = lo; row <= hi; row++) {
              const u = col * w, v = row * h + offset
              capsule(ax + u, ay + v, bx + u, by + v, r)
            }
          }
        }
        ax = bx
        ay = by
      }
    }

    // Composite once per stroke, including all copies and self intersections.
    const { soft, profile, mode } = stroke
    while (count) {
      const k = touched[--count]
      const d = Math.sqrt(distance[k]) / r
      distance[k] = Infinity
      const t = clamp(1 - d)
      const brush = profile === 'plateau' ? ease(clamp(t / (0.32 + soft * 0.58)))
        : profile === 'groove' ? t * t * (1 + soft * 2 * d)
        : ease(t) + (1 - soft) * 2 * d * d * t * t
      const amount = stroke.height * brush
      const z = data[k] - base
      if (mode === 'erase') data[k] = base + z * (1 - amount)
      else if (mode === 'raise') data[k] = base + join(Math.max(0, z), amount * (1 - base), soft) + Math.min(0, z) * (1 - amount)
      else data[k] = base - join(Math.max(0, -z), amount * base, soft) + Math.max(0, z) * (1 - amount)
    }
  }

  function field(data: Float32Array): Field {
    function height(x: number, y: number) {
      if (wrap) {
        const col = Math.floor(x / w + 0.5)
        x -= col * w
        if (stagger) y -= col * h / 2
        y -= Math.floor(y / h + 0.5) * h
      }
      const u = x / sx + nx / 2, v = y / sy + ny / 2
      if (u < 0 || v < 0 || u > nx || v > ny) return base
      const i = Math.min(nx - 1, Math.floor(u)), j = Math.min(ny - 1, Math.floor(v))
      const k = j * stride + i, a = u - i, b = v - j
      return (1 - b) * ((1 - a) * data[k] + a * data[k + 1]) + b * ((1 - a) * data[k + stride] + a * data[k + stride + 1])
    }
    return { height, depthMm: plain.depthMm }
  }

  let prefix = '', full = ''
  let finished = new Float32Array(distance.length).fill(base)
  let current = finished
  let result = field(current)
  return (strokes: DrawStroke[]) => {
    const keys = strokes.map(stroke => JSON.stringify(stroke))
    const key = keys.join(',')
    if (key === full) return result
    const before = keys.slice(0, -1).join(',')
    if (before === full) finished = current
    else if (before !== prefix) {
      finished = new Float32Array(distance.length).fill(base)
      for (let i = 0; i < strokes.length - 1; i++) paint(finished, strokes[i])
    }
    current = finished.slice()
    paint(current, strokes[strokes.length - 1])
    prefix = before
    full = key
    result = field(current)
    return result
  }
}

let cache: { key: string; render: ReturnType<typeof raster> } | undefined

export function drawingField(drawing: Drawing | undefined, size: SizeSpec, cellMm = 2): Field {
  if (!drawing?.strokes.length) return plain
  const tile = normSize(size)
  const pitch = cellMm >= 8 ? 6 : cellMm >= 4 ? 4 : 2
  const key = JSON.stringify([tile, pitch, drawing.symmetry, drawing.wrap, drawing.base])
  if (cache?.key !== key) cache = { key, render: raster(tile, drawing, pitch) }
  return cache.render(drawing.strokes)
}
