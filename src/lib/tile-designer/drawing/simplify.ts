type Point = [number, number]

/** Keep the ends and split at the point farthest from the chord. */
export function simplify(pts: Point[], tolerance = 1.5): Point[] {
  if (!pts.length) return []
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack = [0, pts.length - 1]
  while (stack.length) {
    const end = stack.pop()!, start = stack.pop()!
    const [x, y] = pts[start]
    const dx = pts[end][0] - x, dy = pts[end][1] - y
    const length2 = dx * dx + dy * dy
    let best = tolerance * tolerance, split = -1
    for (let i = start + 1; i < end; i++) {
      const u = pts[i][0] - x, v = pts[i][1] - y
      const t = length2 ? Math.min(1, Math.max(0, (u * dx + v * dy) / length2)) : 0
      const d = (u - t * dx) ** 2 + (v - t * dy) ** 2
      if (d > best) { best = d; split = i }
    }
    if (split !== -1) {
      keep[split] = 1
      stack.push(start, split, split, end)
    }
  }
  const out: Point[] = []
  for (let i = 0; i < pts.length; i++) {
    if (!keep[i]) continue
    const x = Math.round(pts[i][0] / 2) * 2 || 0, y = Math.round(pts[i][1] / 2) * 2 || 0
    const prev = out[out.length - 1]
    if (!prev || x !== prev[0] || y !== prev[1]) out.push([x, y])
  }
  return out
}

/** Round each corner locally, without adding points to the saved stroke. */
export function smoothPoints(pts: Point[]): Point[] {
  if (pts.length < 3) return pts
  const out = [pts[0]]
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i]
    const towards = ([u, v]: Point): Point => {
      const t = Math.min(0.5, 12 / Math.hypot(u - x, v - y))
      return [x + t * (u - x), y + t * (v - y)]
    }
    const a = towards(pts[i - 1]), b = towards(pts[i + 1])
    out.push(a, [(a[0] + 2 * x + b[0]) / 4, (a[1] + 2 * y + b[1]) / 4], b)
  }
  out.push(pts[pts.length - 1])
  return out
}
