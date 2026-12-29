/**
 * A first guess at the wall, so the corners start somewhere useful. Pure function over pixels, no libraries.
 *
 * 1. Shrink the photo to a grid of about 200 cells on the long side, in Lab colour, with a fine texture measure
 *    and a blown-highlight share per cell taken from the full-size pixels.
 * 2. Split the grid into regions of smooth colour (graph-based segmentation, Felzenszwalb and Huttenlocher) at
 *    two scales: a wall with a soft light falloff stays one region, a ceiling line, door frame or sofa edge
 *    splits it.
 * 3. For each large region, fit the biggest quad inside it with upright sides and top and bottom lines that meet
 *    on the horizon (or are both level), so a wall seen at an angle gets a trapezoid. Small enclosed objects
 *    (frames, switches, a clock) are filled first; bright enclosed windows are not.
 * 4. Score by area, with penalties for floors, ceilings, windows and textured surfaces.
 * 5. Snap the winner's sides to the strongest straight edges nearby and step a few pixels inside, so the guess
 *    starts on the wall rather than on a window, the ceiling or the floor.
 */
import type { Pt } from './homography'

type Img = { width: number; height: number; data: Uint8ClampedArray | Uint8Array }

/** Grid cells on the long side of the photo. */
const GRID = 200

/** Largest all-true axis-aligned rectangle in a boolean grid (row-major), by the histogram method. */
export function largestRect(ok: Uint8Array, w: number, h: number): { x: number; y: number; w: number; h: number; area: number } {
  const heights = new Int32Array(w)
  const stack = new Int32Array(w + 1)
  let best = { x: 0, y: 0, w: 0, h: 0, area: 0 }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) heights[x] = ok[y * w + x] ? heights[x] + 1 : 0
    let sp = 0
    for (let x = 0; x <= w; x++) {
      const hx = x < w ? heights[x] : 0
      while (sp && heights[stack[sp - 1]] >= hx) {
        const height = heights[stack[--sp]]
        const left = sp ? stack[sp - 1] + 1 : 0
        const area = height * (x - left)
        if (area > best.area) best = { x: left, y: y - height + 1, w: x - left, h: height, area }
      }
      stack[sp++] = x
    }
  }
  return best
}

export type WallCandidate = { quad: Pt[]; score: number; area: number; why: string }

/** sRGB to linear light, in steps of 1/16 of a level. */
const LIN = Float32Array.from({ length: 255 * 16 + 1 }, (_, i) => {
  const c = i / 16 / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
})
const labF = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)

type Edges = { a: Int32Array; b: Int32Array; w: Float32Array; order: Int32Array }

/** Edges of the 8-connected grid with their colour distance, sorted (bucket sort, a quarter Lab unit each). */
function gridEdges(L: Float32Array, A: Float32Array, B: Float32Array, gw: number, gh: number): Edges {
  const n = gw * gh
  const ea = new Int32Array(4 * n), eb = new Int32Array(4 * n), ew = new Float32Array(4 * n)
  const NB = 1024
  const count = new Int32Array(NB + 1)
  let m = 0
  const add = (p: number, q: number) => {
    const dl = L[p] - L[q], da = A[p] - A[q], db = B[p] - B[q]
    const w = Math.sqrt(dl * dl + da * da + db * db)
    ea[m] = p; eb[m] = q; ew[m] = w; m++
    count[Math.min(NB, (w * 4) | 0)]++
  }
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const p = y * gw + x
    if (x + 1 < gw) add(p, p + 1)
    if (y + 1 < gh) {
      add(p, p + gw)
      if (x + 1 < gw) add(p, p + gw + 1)
      if (x > 0) add(p, p + gw - 1)
    }
  }
  const next = new Int32Array(NB + 1)
  for (let i = 1; i <= NB; i++) next[i] = next[i - 1] + count[i - 1]
  const order = new Int32Array(m)
  for (let e = 0; e < m; e++) order[next[Math.min(NB, (ew[e] * 4) | 0)]++] = e
  return { a: ea, b: eb, w: ew, order }
}

/** Graph-based segmentation (Felzenszwalb and Huttenlocher) with scale k; returns a region id per cell. */
function segment(E: Edges, n: number, k: number, minSize: number): Int32Array {
  const parent = new Int32Array(n), size = new Int32Array(n).fill(1), inner = new Float32Array(n)
  for (let i = 0; i < n; i++) parent[i] = i
  const find = (x: number) => {
    while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x] }
    return x
  }
  const { a: ea, b: eb, w: ew, order } = E
  for (let o = 0; o < order.length; o++) {
    const e = order[o]
    const a = find(ea[e]), b = find(eb[e])
    if (a === b) continue
    const w = ew[e]
    if (w <= Math.min(inner[a] + k / size[a], inner[b] + k / size[b])) {
      const big = size[a] >= size[b] ? a : b, small = big === a ? b : a
      parent[small] = big; size[big] += size[small]; inner[big] = w
    }
  }
  // Fold specks into their most similar neighbour.
  for (let o = 0; o < order.length; o++) {
    const e = order[o]
    const a = find(ea[e]), b = find(eb[e])
    if (a !== b && (size[a] < minSize || size[b] < minSize)) {
      const big = size[a] >= size[b] ? a : b, small = big === a ? b : a
      parent[small] = big; size[big] += size[small]
    }
  }
  const label = new Int32Array(n)
  for (let i = 0; i < n; i++) label[i] = find(i)
  return label
}

/**
 * Fill enclosed holes of a region mask (frames, switches, a clock) but leave a bright window open. The mask is
 * a local box with a one-cell empty margin, so anything that reaches the margin is outside.
 */
function fillHoles(mask: Uint8Array, bw: number, bh: number, L: Float32Array, toGlobal: (i: number) => number, regionL: number, regionN: number) {
  const seen = new Uint8Array(bw * bh)
  const queue = new Int32Array(bw * bh)
  for (let s = 0; s < bw * bh; s++) {
    if (mask[s] || seen[s]) continue
    let qh = 0, qt = 0, open = false, sumL = 0
    queue[qt++] = s; seen[s] = 1
    while (qh < qt) {
      const p = queue[qh++]
      const x = p % bw, y = (p - x) / bw
      if (x === 0 || y === 0 || x === bw - 1 || y === bh - 1) { open = true; continue }
      sumL += L[toGlobal(p)]
      if (!mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; queue[qt++] = p - 1 }
      if (!mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; queue[qt++] = p + 1 }
      if (!mask[p - bw] && !seen[p - bw]) { seen[p - bw] = 1; queue[qt++] = p - bw }
      if (!mask[p + bw] && !seen[p + bw]) { seen[p + bw] = 1; queue[qt++] = p + bw }
    }
    if (open) continue
    const window = qt > regionN * 0.03 && sumL / qt > regionL + 10
    if (qt < regionN * 0.35 && !window) for (let i = 0; i < qt; i++) mask[queue[i]] = 1
  }
}

/** The k-th smallest of v[0..n) (quickselect, reorders v). */
function select(v: Float64Array, n: number, k: number) {
  let lo = 0, hi = n - 1
  while (lo < hi) {
    const pivot = v[(lo + hi) >> 1]
    let i = lo, j = hi
    while (i <= j) {
      while (v[i] < pivot) i++
      while (v[j] > pivot) j--
      if (i <= j) { const t = v[i]; v[i] = v[j]; v[j] = t; i++; j-- }
    }
    if (k <= j) hi = j
    else if (k >= i) lo = i
    else break
  }
  return v[k]
}

const SLOPES = 33, SMAX = 0.5
const SLOPE = Array.from({ length: SLOPES }, (_, i) => -SMAX + (2 * SMAX * i) / (SLOPES - 1))

/** A wall quad on the grid: upright sides at x0 and x1 (cell edges), top and bottom lines y = a + b * x. */
type GridQuad = { x0: number; x1: number; ta: number; tb: number; ba: number; bb: number; area: number }

/**
 * Biggest quad with upright sides inside a local mask, grown from the largest rectangle: fit the top and bottom
 * lines to the region's edge over the current span (each line may leave a few columns over the edge), then
 * move the sides while the columns between the lines stay covered. yOff and gh place the box in the photo, for
 * the horizon test.
 */
function fitQuad(mask: Uint8Array, bw: number, bh: number, yOff: number, gh: number): GridQuad | null {
  const r = largestRect(mask, bw, bh)
  if (r.w < 3 || r.h < 3) return null
  let x0 = r.x, x1 = r.x + r.w
  let ta = r.y, tb = 0, ba = r.y + r.h, bb = 0
  const top = new Float64Array(bw), bot = new Float64Array(bw), xs = new Float64Array(bw), tmp = new Float64Array(bw)
  const tA = new Float64Array(SLOPES), tG = new Float64Array(SLOPES), bA = new Float64Array(SLOPES), bG = new Float64Array(SLOPES)
  const cover = (x: number) => {
    const xc = x + 0.5
    const y0 = Math.max(0, Math.ceil(ta + tb * xc)), y1 = Math.min(bh, Math.floor(ba + bb * xc))
    if (y1 - y0 < 2) return 0
    let c = 0
    for (let y = y0; y < y1; y++) c += mask[y * bw + x]
    return c / (y1 - y0)
  }
  for (let iter = 0; iter < 3; iter++) {
    // Column runs through the middle of the current quad.
    let m = 0
    for (let x = x0; x < x1; x++) {
      const xc = x + 0.5
      const yc = Math.min(bh - 1, Math.max(0, Math.round((ta + tb * xc + ba + bb * xc) / 2)))
      if (!mask[yc * bw + x]) continue
      let y0 = yc, y1 = yc
      while (y0 > 0 && mask[(y0 - 1) * bw + x]) y0--
      while (y1 < bh - 1 && mask[(y1 + 1) * bw + x]) y1++
      xs[m] = xc; top[m] = y0; bot[m] = y1 + 1; m++
    }
    if (m < 3) return null
    // For each slope: the line that leaves at most 6% of columns over the edge, and the area it gives away.
    const kTop = Math.floor(0.94 * (m - 1)), kBot = Math.floor(0.06 * (m - 1))
    for (let si = 0; si < SLOPES; si++) {
      const b = SLOPE[si]
      let sumT = 0, sumB = 0, sumX = 0
      for (let i = 0; i < m; i++) { sumT += top[i]; sumB += bot[i]; sumX += xs[i] }
      for (let i = 0; i < m; i++) tmp[i] = top[i] - b * xs[i]
      const a = select(tmp, m, kTop)
      tA[si] = a; tG[si] = m * a + b * sumX - sumT
      for (let i = 0; i < m; i++) tmp[i] = bot[i] - b * xs[i]
      const a2 = select(tmp, m, kBot)
      bA[si] = a2; bG[si] = sumB - m * a2 - b * sumX
    }
    // Keep the tightest pair a real wall can make: its top and bottom lines meet at a vanishing point on the
    // horizon, left or right of the wall, or are both level when the wall faces the camera.
    let best = Infinity
    for (let i = 0; i < SLOPES; i++) for (let j = 0; j < SLOPES; j++) {
      const cost = tG[i] + bG[j]
      if (cost >= best) continue
      const st = SLOPE[i], sb = SLOPE[j]
      if (Math.abs(st) > 0.04 || Math.abs(sb) > 0.04) {
        // Seen at an angle: the top line rises where the bottom line falls (the horizon lies between them).
        if (st * sb >= 0) continue
        const xv = (bA[j] - tA[i]) / (st - sb), yv = yOff + tA[i] + st * xv
        if (yv < gh * 0.1 || yv > gh * 0.9 || (xv > x0 && xv < x1)) continue
      }
      best = cost; ta = tA[i]; tb = st; ba = bA[j]; bb = sb
    }
    if (best === Infinity) return null
    // Move the sides: grow while a column is mostly inside, shrink while it is mostly outside.
    while (x0 > 0 && cover(x0 - 1) >= 0.92) x0--
    while (x1 < bw && cover(x1) >= 0.92) x1++
    while (x1 - x0 > 3 && cover(x0) < 0.75) x0++
    while (x1 - x0 > 3 && cover(x1 - 1) < 0.75) x1--
  }
  const hl = ba - ta + (bb - tb) * x0, hr = ba - ta + (bb - tb) * x1
  if (hl < 2 || hr < 2) return null
  return { x0, x1, ta, tb, ba, bb, area: ((hl + hr) / 2) * (x1 - x0) }
}

/** Ranked wall candidates, best first, as grid-accurate quads in image pixels. The page uses suggestWall. */
export function wallCandidates(img: Img, debug?: { label?: Int32Array; gw?: number; gh?: number }): WallCandidate[] {
  const W = img.width, H = img.height
  if (W < 32 || H < 32) return []
  const s = Math.max(1, Math.round(Math.max(W, H) / GRID))
  const gw = Math.floor(W / s), gh = Math.floor(H / s)
  const n = gw * gh
  const d = img.data
  const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n), T = new Float32Array(n), Hi = new Float32Array(n)
  // Per cell: mean colour, fine texture (mean step between neighbouring samples) and share of blown pixels.
  // Big cells are sampled on every second pixel and row, which keeps this pass short on a 1600 px photo.
  const p = s >= 4 ? 2 : 1, per = Math.floor(s / p)
  const sr = new Float64Array(gw), sg = new Float64Array(gw), sb = new Float64Array(gw), st = new Float64Array(gw), sh = new Float64Array(gw)
  let prevRow = new Float32Array(gw * per), row = new Float32Array(gw * per)
  for (let j = 0; j < gh; j++) {
    sr.fill(0); sg.fill(0); sb.fill(0); st.fill(0); sh.fill(0)
    for (let yy = 0; yy < per; yy++) {
      const rowStart = (j * s + yy * p) * W
      for (let i = 0, x = 0; i < gw; i++) {
        let k = 4 * (rowStart + i * s)
        for (let xx = 0; xx < per; xx++, x++, k += 4 * p) {
          const l = d[k] * 0.3 + d[k + 1] * 0.59 + d[k + 2] * 0.11
          row[x] = l
          sr[i] += d[k]; sg[i] += d[k + 1]; sb[i] += d[k + 2]
          if (l > 250) sh[i]++
          if (xx) st[i] += Math.abs(l - row[x - 1])
          if (yy) st[i] += Math.abs(l - prevRow[x])
        }
      }
      const t = prevRow; prevRow = row; row = t
    }
    const cnt = per * per
    for (let i = 0; i < gw; i++) {
      const lr = LIN[Math.round((sr[i] / cnt) * 16)], lg = LIN[Math.round((sg[i] / cnt) * 16)], lb = LIN[Math.round((sb[i] / cnt) * 16)]
      const fx = labF((0.4124 * lr + 0.3576 * lg + 0.1805 * lb) / 0.9505)
      const fy = labF(0.2126 * lr + 0.7152 * lg + 0.0722 * lb)
      const fz = labF((0.0193 * lr + 0.1192 * lg + 0.9505 * lb) / 1.089)
      const c = j * gw + i
      L[c] = 116 * fy - 16; A[c] = 500 * (fx - fy); B[c] = 200 * (fy - fz)
      T[c] = st[i] / cnt; Hi[c] = sh[i] / cnt
    }
  }
  // A light blur so JPEG blocks and grain do not split a wall.
  const blur = (src: Float32Array) => {
    const out = new Float32Array(n)
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      let sum = 0, wsum = 0
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy
        if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue
        const w = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1
        sum += src[yy * gw + xx] * w; wsum += w
      }
      out[y * gw + x] = sum / wsum
    }
    return out
  }
  const Lb = blur(L), Ab = blur(A), Bb = blur(B)
  // The photo's own grain: plain walls sit near the low end of the cell texture.
  const grain = Math.max(0.6, select(Float64Array.from(T), n, Math.floor(n * 0.1)))
  if (debug) Object.assign(debug, { gw, gh })

  const out: WallCandidate[] = []
  // Two scales: the fine one separates a wall from a ceiling or floor of a similar colour, the coarse one keeps
  // a wall with a strong light falloff whole.
  const edges = gridEdges(Lb, Ab, Bb, gw, gh)
  for (const k of [300, 900]) {
    const label = segment(edges, n, k, Math.max(8, Math.round(n * 0.002)))
    if (debug && k === 900) debug.label = label
    // Region sums and bounding boxes, keyed by root cell.
    const cnt = new Int32Array(n), sumL = new Float64Array(n), sumT = new Float64Array(n), sumHi = new Float64Array(n)
    const sumM = new Float64Array(n), cntM = new Int32Array(n)
    const bx0 = new Int32Array(n).fill(gw), by0 = new Int32Array(n).fill(gh), bx1 = new Int32Array(n), by1 = new Int32Array(n)
    for (let c = 0; c < n; c++) {
      const id = label[c], x = c % gw, y = (c - x) / gw
      cnt[id]++; sumL[id] += L[c]; sumT[id] += T[c]; sumHi[id] += Hi[c]
      // Mid-scale ripple (curtain folds, blinds, patterns): tone change over four cells, inside the region.
      if (x >= 2 && y >= 2 && x < gw - 2 && y < gh - 2 && label[c - 2] === id && label[c + 2] === id && label[c - 2 * gw] === id && label[c + 2 * gw] === id) {
        sumM[id] += Math.max(Math.abs(Lb[c + 2] - Lb[c - 2]), Math.abs(Lb[c + 2 * gw] - Lb[c - 2 * gw])); cntM[id]++
      }
      if (x < bx0[id]) bx0[id] = x
      if (x > bx1[id]) bx1[id] = x
      if (y < by0[id]) by0[id] = y
      if (y > by1[id]) by1[id] = y
    }
    // Cells grouped by region (counting sort), so each region's mask is built from its own cells.
    const first = new Int32Array(n + 1)
    for (let id = 0; id < n; id++) first[id + 1] = first[id] + cnt[id]
    const cells = new Int32Array(n), fillAt = first.slice(0, n)
    for (let c = 0; c < n; c++) cells[fillAt[label[c]]++] = c
    for (let id = 0; id < n; id++) {
      if (cnt[id] < n * 0.02) continue
      const meanL = sumL[id] / cnt[id], tex = sumT[id] / cnt[id] / grain, hi = sumHi[id] / cnt[id]
      const mid = cntM[id] ? sumM[id] / cntM[id] : 0
      // Local mask with a one-cell margin.
      const ox = bx0[id] - 1, oy = by0[id] - 1, bw = bx1[id] - bx0[id] + 3, bh = by1[id] - by0[id] + 3
      const mask = new Uint8Array(bw * bh)
      for (let e = first[id]; e < first[id + 1]; e++) {
        const c = cells[e], x = c % gw
        mask[((c - x) / gw - oy) * bw + (x - ox)] = 1
      }
      const toGlobal = (i: number) => { const x = i % bw, y = (i - x) / bw; return (y + oy) * gw + (x + ox) }
      fillHoles(mask, bw, bh, L, toGlobal, meanL, cnt[id])
      const q = fitQuad(mask, bw, bh, oy, gh)
      if (!q) continue
      const xm = (q.x0 + q.x1) / 2
      const yTop = (oy + q.ta + q.tb * xm) / gh, yBot = (oy + q.ba + q.bb * xm) / gh
      let score = q.area / n
      const why: string[] = []
      // Plaster and paint are smooth; carpet, wood grain, fabric and blinds are not.
      if (tex > 2) { score *= Math.max(0.1, 1 - (tex - 2) / 4); why.push('textured') }
      // Folds, blinds and patterns ripple over a few cells; paint under a light falloff hardly does.
      if (mid > 0.8) { score /= 1 + 1.5 * (mid - 0.8); why.push('ripple') }
      // Floors fill the bottom of the frame, ceilings a band along the top.
      if (yTop > 0.5 || (yTop + yBot) / 2 > 0.7) { score *= 0.15; why.push('floor') }
      if (yTop < 0.02 && yBot < 0.4) { score *= 0.3; why.push('ceiling') }
      // Windows and lamps: blown-out light with structure in it.
      if (hi > 0.3 && tex > 1.3) { score *= 0.3; why.push('window') }
      // Back to image pixels at cell edges; suggestWall snaps the winner to the photo's own edges.
      const xa = (q.x0 + ox) * s, xb = (q.x1 + ox) * s
      const yAt = (a: number, b: number, xpx: number) => (oy + a + b * (xpx / s - ox)) * s
      const quad: Pt[] = [[xa, yAt(q.ta, q.tb, xa)], [xb, yAt(q.ta, q.tb, xb)], [xb, yAt(q.ba, q.bb, xb)], [xa, yAt(q.ba, q.bb, xa)]]
      for (const p of quad) { p[0] = Math.min(W, Math.max(0, p[0])); p[1] = Math.min(H, Math.max(0, p[1])) }
      out.push({ quad, score, area: q.area / n, why: `k${k} L ${meanL.toFixed(0)} tex ${tex.toFixed(1)} mid ${mid.toFixed(2)} hi ${hi.toFixed(2)} ${why.join(' ')}` })
    }
  }
  return out.sort((a, b) => b.score - a.score)
}

/**
 * Snap each side of a quad to the strongest straight edge within reach (ceiling line, skirting, wall corner),
 * then step pad pixels inside so every corner starts on the wall. Sides on the photo border stay put.
 */
export function refineQuad(img: Img, quad: Pt[], reach: number, pad: number): Pt[] {
  const W = img.width, H = img.height, d = img.data
  const lum = (x: number, y: number) => {
    const xi = Math.min(W - 1, Math.max(0, Math.round(x))), yi = Math.min(H - 1, Math.max(0, Math.round(y)))
    const k = 4 * (yi * W + xi)
    return d[k] * 0.3 + d[k + 1] * 0.59 + d[k + 2] * 0.11
  }
  const cx = quad.reduce((a, p) => a + p[0], 0) / 4, cy = quad.reduce((a, p) => a + p[1], 0) / 4
  // Each side as two end points and an inward unit normal.
  const lines = quad.map((p, i) => {
    const q = quad[(i + 1) % 4]
    const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy) || 1
    let nrm: Pt = [-dy / len, dx / len]
    if ((cx - p[0]) * nrm[0] + (cy - p[1]) * nrm[1] < 0) nrm = [-nrm[0], -nrm[1]]
    return { p: [p[0], p[1]] as Pt, q: [q[0], q[1]] as Pt, n: nrm }
  })
  const SAMPLES = 48
  // Mean contrast across a line, sampled over its middle 80%.
  const edge = (p: Pt, q: Pt, nrm: Pt) => {
    let sum = 0
    for (let k = 0; k < SAMPLES; k++) {
      const t = 0.1 + (0.8 * k) / (SAMPLES - 1)
      const x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t
      sum += Math.abs(lum(x + nrm[0] * 1.5, y + nrm[1] * 1.5) - lum(x - nrm[0] * 1.5, y - nrm[1] * 1.5))
    }
    return sum / SAMPLES
  }
  const onBorder = (p: Pt, q: Pt) =>
    (p[0] <= 2 && q[0] <= 2) || (p[1] <= 2 && q[1] <= 2) || (p[0] >= W - 2 && q[0] >= W - 2) || (p[1] >= H - 2 && q[1] >= H - 2)
  for (const l of lines) {
    if (onBorder(l.p, l.q)) continue
    const base = edge(l.p, l.q, l.n)
    let best = base, bu = 0, bv = 0
    for (let u = -reach; u <= reach; u++) for (let v = -reach; v <= reach; v++) {
      const e = edge([l.p[0] + l.n[0] * u, l.p[1] + l.n[1] * u], [l.q[0] + l.n[0] * v, l.q[1] + l.n[1] * v], l.n)
      if (e > best) { best = e; bu = u; bv = v }
    }
    // Only a clear edge moves the side.
    if (best < 6 || best < base * 1.2) { bu = 0; bv = 0 }
    l.p = [l.p[0] + l.n[0] * (bu + pad), l.p[1] + l.n[1] * (bu + pad)]
    l.q = [l.q[0] + l.n[0] * (bv + pad), l.q[1] + l.n[1] * (bv + pad)]
  }
  // Corners where neighbouring sides meet.
  const meet = (a: { p: Pt; q: Pt }, b: { p: Pt; q: Pt }, keep: Pt): Pt => {
    const d1x = a.q[0] - a.p[0], d1y = a.q[1] - a.p[1], d2x = b.q[0] - b.p[0], d2y = b.q[1] - b.p[1]
    const den = d1x * d2y - d1y * d2x
    if (Math.abs(den) < 1e-9) return keep
    const t = ((b.p[0] - a.p[0]) * d2y - (b.p[1] - a.p[1]) * d2x) / den
    return [a.p[0] + d1x * t, a.p[1] + d1y * t]
  }
  const out = quad.map((p, i) => {
    const c = meet(lines[(i + 3) % 4], lines[i], p)
    return [Math.min(W, Math.max(0, c[0])), Math.min(H, Math.max(0, c[1]))] as Pt
  })
  // A snap must not fold the quad or shrink it to a sliver; keep the grid quad then.
  return convex(out) && area(out) > 0.5 * area(quad) ? out : quad
}

const area = (q: Pt[]) => Math.abs(q.reduce((a, p, i) => { const n = q[(i + 1) % q.length]; return a + p[0] * n[1] - n[0] * p[1] }, 0)) / 2

/** True when the quad turns the same way at every corner. */
function convex(q: Pt[]) {
  let sign = 0
  for (let i = 0; i < q.length; i++) {
    const a = q[i], b = q[(i + 1) % q.length], c = q[(i + 2) % q.length]
    const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    if (Math.abs(z) < 1e-9) continue
    if (sign && Math.sign(z) !== sign) return false
    sign = Math.sign(z)
  }
  return sign !== 0
}

/**
 * Suggest the wall quad (TL, TR, BR, BL) in image pixels. Falls back to a centred box when nothing in the photo
 * looks like a plain wall of a useful size.
 */
export function suggestWall(img: Img): Pt[] {
  return suggestWalls(img, 1)[0]
}

/**
 * The best few walls, best first, each refined onto the photo's edges, for "Try another wall". Candidates that mostly
 * cover one already listed are skipped, so each press shows a different part of the room. Always at least one quad.
 */
export function suggestWalls(img: Img, max = 4): Pt[][] {
  const W = img.width, H = img.height
  const fallback: Pt[] = [[W * 0.18, H * 0.14], [W * 0.82, H * 0.14], [W * 0.82, H * 0.66], [W * 0.18, H * 0.66]]
  const cands = wallCandidates(img).filter((c) => c.score >= 0.04)
  if (!cands.length) return [fallback]
  const cell = Math.max(1, Math.round(Math.max(W, H) / GRID))
  const box = (q: Pt[]) => [Math.min(...q.map((v) => v[0])), Math.min(...q.map((v) => v[1])), Math.max(...q.map((v) => v[0])), Math.max(...q.map((v) => v[1]))]
  const overlap = (a: number[], b: number[]) => {
    const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])), iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
    const sa = (a[2] - a[0]) * (a[3] - a[1]), sb = (b[2] - b[0]) * (b[3] - b[1])
    return (ix * iy) / Math.max(1, Math.min(sa, sb))
  }
  const out: Pt[][] = [], boxes: number[][] = []
  for (const c of cands) {
    if (out.length >= max) break
    const b = box(c.quad)
    if (boxes.some((o) => overlap(o, b) > 0.6)) continue
    out.push(refineQuad(img, c.quad, Math.round(cell * 1.5), Math.max(2, Math.round(Math.max(W, H) * 0.003))))
    boxes.push(b)
  }
  // A generous frame as the last choice, when it differs from every guess.
  if (out.length < max && !boxes.some((o) => overlap(o, box(fallback)) > 0.6)) out.push(fallback)
  return out
}
