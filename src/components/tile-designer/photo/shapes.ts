import type { Pt } from './homography'

export type Shape = { points: Pt[]; soft: boolean }
type Size = { w: number; h: number }
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x))
function bounds(points: Pt[], axis: 0 | 1) {
  const values = points.map(p => p[axis])
  return [Math.min(...values), Math.max(...values)]
}
export function centre(points: Pt[]): Pt {
  const [l, r] = bounds(points, 0), [t, b] = bounds(points, 1)
  return [(l + r) / 2, (t + b) / 2]
}
export function add(wall: Pt[], size: Size, offset: number): Shape {
  const [l, r] = bounds(wall, 0), [t, b] = bounds(wall, 1)
  const w = .15 * (r - l), h = .15 * (b - t)
  const x = clamp((l + r) / 2 + offset, w, size.w - w), y = clamp((t + b) / 2 + offset, h, size.h - h)
  return { soft: false, points: [[x - w, y - h], [x + w, y - h], [x + w, y + h], [x - w, y + h]] }
}
// Index -1 translates the entire outline, preserving its dimensions at the boundary.
export function move(s: Shape, i: number, [dx, dy]: Pt, size: Size): Shape {
  const targets = i < 0 ? s.points : [s.points[i]]
  const [l, r] = bounds(targets, 0), [t, b] = bounds(targets, 1)
  return {
    ...s, points: s.points.map((p, j) => i < 0 || j === i ?
      [p[0] + clamp(dx, -l, size.w - r), p[1] + clamp(dy, -t, size.h - b)] : p)
  }
}
export function insert(s: Shape, i: number, p: Pt): Shape {
  if (s.points.length >= 40) return s
  const points = s.points.slice()
  points.splice(i + 1, 0, p)
  return { ...s, points }
}
export function remove(s: Shape, i: number): Shape {
  return s.points.length <= 3 ? s : { ...s, points: s.points.filter((_, j) => j !== i) }
}

// Sample the same closed Catmull-Rom curve for display, picking and rasterisation.
export function outline({ points: p, soft }: Shape) {
  const n = p.length
  return p.flatMap((b, i) => {
    const a = p[(i + n - 1) % n], c = p[(i + 1) % n], d = p[(i + 2) % n]
    return Array.from({ length: soft ? 16 : 1 }, (_, k) => {
      const t = k / 16
      const at = (j: number) => b[j] + .5 * t * (c[j] - a[j] + t * (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j] + t * (3 * (b[j] - c[j]) + d[j] - a[j])))
      return { i, p: [at(0), at(1)] as Pt }
    })
  })
}
export const path = (s: Shape) => 'M' + outline(s).map(v => v.p.join(',')).join('L') + 'Z'
export function hit(s: Shape, [x, y]: Pt, radius: number, handles: boolean) {
  let nearest = radius, index = -1
  if (handles) {
    s.points.forEach(([a, b], i) => {
      const distance = Math.hypot(a - x, b - y)
      if (distance <= nearest) { nearest = distance; index = i }
    })
    if (index >= 0) return { kind: 'point', index }
    const [a, b] = centre(s.points)
    if (Math.hypot(a - x, b - y) <= radius) return { kind: 'grip', index: -1 }
  }
  const line = outline(s)
  let winding = 0
  line.forEach(({ i, p: [a, b] }, j) => {
    const [u, v] = line[(j + 1) % line.length].p
    const dx = u - a, dy = v - b
    const t = clamp(((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1), 0, 1)
    const distance = Math.hypot(a + t * dx - x, b + t * dy - y)
    if (distance <= nearest) { nearest = distance; index = i }
    if ((b > y) !== (v > y) && x < a + (y - b) * dx / dy) winding += dy > 0 ? 1 : -1
  })
  return { kind: index >= 0 ? 'edge' : winding ? 'inside' : 'outside', index }
}
export function overlaps(s: Shape, wall: Pt[]) {
  const polygon = { points: wall, soft: false }
  const line = outline(s)
  if (wall.some(p => hit(s, p, 0, false).kind !== 'outside')) return true
  return line.some(({ p: a }, i) => {
    if (hit(polygon, a, 0, false).kind !== 'outside') return true
    const b = line[(i + 1) % line.length].p
    const side = (u: Pt, v: Pt, p: Pt) => (v[0] - u[0]) * (p[1] - u[1]) - (v[1] - u[1]) * (p[0] - u[0])
    return wall.some((c, j) => {
      const d = wall[(j + 1) % wall.length]
      return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
    })
  })
}
export function fillMask(canvas: HTMLCanvasElement, shapes: Shape[], brush: HTMLCanvasElement, eraser: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!
  ctx.save()
  ctx.drawImage(brush, 0, 0)
  ctx.filter = 'blur(1.5px)'
  ctx.fillStyle = '#fff'
  for (const shape of shapes) ctx.fill(new Path2D(path(shape)), 'nonzero')
  ctx.filter = 'none'
  // PaintMask is opaque grayscale. Screen on the negative gives mask * (1 - eraser).
  ctx.globalCompositeOperation = 'difference'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.globalCompositeOperation = 'screen'
  ctx.drawImage(eraser, 0, 0)
  ctx.globalCompositeOperation = 'difference'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.restore()
}
