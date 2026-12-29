/**
 * The bare wall caught between a rough brush stroke and the object it was drawn round. Left alone it shows as a pale
 * rim round the sofa. Starting from the outer edge of the stroke, the wall is followed inwards until the photo changes
 * (the object's own outline). Where no outline turns up within reach (a white sofa on a white wall), that stretch of
 * the stroke is left exactly as the visitor painted it: when unsure, the object stays in front.
 */
export type RimInput = {
  /** Photo pixels, sRGB, 4 bytes each. */
  data: Uint8ClampedArray
  w: number
  h: number
  /** 0 bare tiles, 1 painted by this stroke, 2 in front already. The search starts beside a 0 and stays on 1. */
  region: Uint8Array
  /** 1 where the pixel looks like bare wall: only there may the search start. */
  isWall: (i: number) => boolean
  /** 1 on the line the visitor drew, when the search must not cross it (an open stroke: the line is on the object). */
  stop?: Uint8Array | null
  /** How far in the search may go, px. */
  reach: number
}

/** Colour step (sRGB units, 0 to 255) that counts as the object's outline, against the wall followed so far: finer on
 *  a smooth wall, coarser on a grainy one. */
const STEP_MIN = 7, STEP_MAX = 15
/** The search keeps this far from an outline, so it cannot slip through a small gap in it. The cut makes it up. */
const GUARD = 2

/** Returns 0 to 255 per pixel: how much of the stroke to take away. Null when there is nothing to do. */
export function wallRim({ data, w, h, region, isWall, stop, reach }: RimInput): Uint8Array | null {
  const n = w * h
  const from = new Int32Array(n).fill(-1)
  const depth = new Uint16Array(n)
  const queue: number[] = []
  // Lightly smoothed photo, so grain is not taken for an outline.
  const soft = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) {
    const x = i % w, l = x > 0 ? i - 1 : i, r = x < w - 1 ? i + 1 : i, u = i >= w ? i - w : i, d = i < n - w ? i + w : i
    for (let c = 0; c < 3; c++) soft[3 * i + c] = (2 * data[4 * i + c] + data[4 * l + c] + data[4 * r + c] + data[4 * u + c] + data[4 * d + c]) / 6
  }
  const ref = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) {
    if (region[i] !== 1) continue
    const x = i % w
    const edge = (x > 0 && !region[i - 1]) || (x < w - 1 && !region[i + 1]) || (i >= w && !region[i - w]) || (i < n - w && !region[i + w])
    if (!edge || !isWall(i)) continue
    from[i] = i
    for (let c = 0; c < 3; c++) ref[3 * i + c] = soft[3 * i + c]
    queue.push(i)
  }
  if (!queue.length) return null
  const grain = queue.map((i) => (i % w > 2 ? Math.abs(soft[3 * i + 1] - soft[3 * (i - 3) + 1]) : 0)).sort((a, b) => a - b)[queue.length >> 1]
  const step = Math.min(STEP_MAX, Math.max(STEP_MIN, 3 + 5 * grain))
  /** Largest colour difference to the wall at i, over the pixel j and its guard points. */
  const change = (i: number, j: number) => {
    const x = j % w
    let far = 0
    for (const k of [j, x >= GUARD ? j - GUARD : j, x < w - GUARD ? j + GUARD : j, j >= GUARD * w ? j - GUARD * w : j, j < n - GUARD * w ? j + GUARD * w : j])
      for (let c = 0; c < 3; c++) far = Math.max(far, Math.abs(soft[3 * k + c] - ref[3 * i + c]))
    return far
  }
  const lost: number[] = [], met: number[] = []
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q], x = i % w
    if (stop?.[i] || depth[i] >= reach) { lost.push(from[i]); continue }
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i >= w ? i - w : -1, i < n - w ? i + w : -1]) {
      if (j < 0 || region[j] !== 1 || from[j] >= 0) continue
      if (change(i, j) > step) { met.push(from[i]); continue }
      from[j] = from[i]
      depth[j] = depth[i] + 1
      // The wall's own light may drift slowly along the way; an outline is a step.
      for (let c = 0; c < 3; c++) ref[3 * j + c] = 0.94 * ref[3 * i + c] + 0.06 * soft[3 * j + c]
      queue.push(j)
    }
  }
  // Every start whose search ran out of reach, and the stretch around it, keeps the paint. So does a stretch that met
  // no outline at all: its search only ran into the search from another side.
  const cell = Math.max(4, Math.round(reach / 4)), gw = Math.ceil(w / cell), gh = Math.ceil(h / cell)
  const cellOf = (s: number) => Math.floor(Math.floor(s / w) / cell) * gw + Math.floor((s % w) / cell)
  const around = (starts: number[], r: number) => {
    const g = new Uint8Array(gw * gh)
    for (const s of starts) {
      const c = cellOf(s), a = c % gw, b = (c - a) / gw
      if (g[c] === 2) continue
      for (let y = Math.max(0, b - r); y <= Math.min(gh - 1, b + r); y++) for (let x = Math.max(0, a - r); x <= Math.min(gw - 1, a + r); x++) g[y * gw + x] ||= 1
      g[c] = 2
    }
    return g
  }
  const unsure = around(lost, 0), sure = around(met, 1)
  const cut = new Uint8Array(n)
  let any = false
  for (const i of queue) {
    const c = cellOf(from[i])
    if (unsure[c] || !sure[c]) continue
    cut[i] = 1
    any = true
  }
  if (!any) return null
  // A speck is a pale spot on the object that the stroke happened to cross, not a rim.
  const seen = new Uint8Array(n)
  for (const s of queue) {
    if (!cut[s] || seen[s]) continue
    const part = [s]
    seen[s] = 1
    for (let q = 0; q < part.length; q++) {
      const i = part[q], x = i % w
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i >= w ? i - w : -1, i < n - w ? i + w : -1]) if (j >= 0 && cut[j] && !seen[j]) { seen[j] = 1; part.push(j) }
    }
    if (part.length < (reach * reach) / 16) for (const i of part) cut[i] = 0
  }
  // Up to the outline, and one pixel in: the outline itself is a mix of wall and object. Then soften.
  let grown = cut
  for (let k = 0; k <= GUARD; k++) {
    const next = Uint8Array.from(grown)
    for (let i = 0; i < n; i++) if (grown[i]) {
      const x = i % w
      if (x > 0) next[i - 1] = 1
      if (x < w - 1) next[i + 1] = 1
      if (i >= w) next[i - w] = 1
      if (i < n - w) next[i + w] = 1
    }
    grown = next
  }
  // A 5 x 5 average with more contrast: evens out the small steps of the search, and leaves a soft edge of about 2 px.
  // Outside the stroke nothing was painted, so it counts as taken away; what was in front already does not.
  const out = new Uint8Array(n)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x
    if (region[i] !== 1) continue
    let s = 0, k = 0, near = false
    for (let b = Math.max(0, y - 2); b <= Math.min(h - 1, y + 2); b++) for (let a = Math.max(0, x - 2); a <= Math.min(w - 1, x + 2); a++) {
      const j = b * w + a
      if (grown[j] && region[j] === 1) { near = true; s++ } else if (!region[j]) s++
      k++
    }
    if (near) out[i] = Math.round(255 * Math.min(1, Math.max(0, (1.6 * s) / k - 0.3)))
  }
  return out
}
