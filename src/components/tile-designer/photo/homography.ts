/**
 * Projective geometry for the photo step. No dependencies.
 * Points are [x, y] in pixels. Matrices are 3x3 row-major.
 */

export type Pt = [number, number]

/** Typical phone main camera: about 26 mm equivalent, focal length near 0.72 of the long side. */
export const PHONE_FOCAL = 0.72
export type Mat3 = number[]

/** Solve A x = b by Gaussian elimination with partial pivoting. Returns null if singular. */
export function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length
  const M = A.map((row, i) => [...row, b[i]])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-12) return null
    if (p !== c) {
      const t = M[p]
      M[p] = M[c]
      M[c] = t
    }
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c]
      if (f === 0) continue
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  const x = new Array<number>(n).fill(0)
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n]
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]
    x[r] = s / M[r][r]
  }
  return x
}

/** 4-point DLT: the homography H (h33 = 1) with H * src[i] = dst[i]. Solves the 8x8 system directly. */
export function homographyFromPoints(src: Pt[], dst: Pt[]): Mat3 | null {
  const A: number[][] = []
  const b: number[] = []
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i]
    const [X, Y] = dst[i]
    A.push([x, y, 1, 0, 0, 0, -x * X, -y * X])
    b.push(X)
    A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y])
    b.push(Y)
  }
  const h = solveLinear(A, b)
  if (!h) return null
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1]
}

export function applyH(H: Mat3, x: number, y: number): Pt {
  const w = H[6] * x + H[7] * y + H[8]
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]
}

export function invert3(m: Mat3): Mat3 | null {
  const [a, b, c, d, e, f, g, h, i] = m
  const A = e * i - f * h
  const B = -(d * i - f * g)
  const C = d * h - e * g
  const det = a * A + b * B + c * C
  if (Math.abs(det) < 1e-18) return null
  const s = 1 / det
  return [
    A * s,
    -(b * i - c * h) * s,
    (b * f - c * e) * s,
    B * s,
    (a * i - c * g) * s,
    -(a * f - c * d) * s,
    C * s,
    -(a * h - b * g) * s,
    (a * e - b * d) * s,
  ]
}

export const UNIT_SQUARE: Pt[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
]

/** Homography taking the unit square (TL, TR, BR, BL) to the quad in image pixels. */
export function unitToQuad(quad: Pt[]): Mat3 | null {
  return homographyFromPoints(UNIT_SQUARE, quad)
}

/** True when the quad (TL, TR, BR, BL) is convex, keeps its winding, and is not tiny. */
export function isValidQuad(q: Pt[], imgW: number, imgH: number): boolean {
  let area = 0
  for (let i = 0; i < 4; i++) {
    const a = q[i]
    const b = q[(i + 1) % 4]
    const c = q[(i + 2) % 4]
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    if (cross <= 1e-6) return false
    area += a[0] * b[1] - b[0] * a[1]
  }
  return Math.abs(area) / 2 > imgW * imgH * 0.015
}

const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: number[], b: number[]) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** Plain ratio from the side lengths in the image. Fallback when the geometry is degenerate. */
export function flatAspect(q: Pt[]): number {
  const w = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2
  const h = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2
  return w / Math.max(h, 1e-6)
}

/**
 * Estimate the true width / height of the rectangle seen as quad (TL, TR, BR, BL), for a focal length in pixels
 * (given, recovered from the quad, or a typical phone's). Square pixels, principal point at the image centre.
 * Falls back to the flat side ratio when the result looks implausible.
 */
export function rectifiedAspect(q: Pt[], imgW: number, imgH: number, focalPx?: number): number {
  const flat = flatAspect(q)
  const u0 = imgW / 2
  const v0 = imgH / 2
  const k = quadVectors(q)
  if (!k) return flat
  const { n2, n3 } = k
  const f = focalPx ?? focalFromQuad(q, imgW, imgH) ?? PHONE_FOCAL * Math.max(imgW, imgH)
  const len2 = (n: number[]) => {
    const x = (n[0] - u0 * n[2]) / f
    const y = (n[1] - v0 * n[2]) / f
    return x * x + y * y + n[2] * n[2]
  }
  const r = Math.sqrt(len2(n2) / len2(n3))
  if (!isFinite(r) || r <= 0) return flat
  // Plausibility: a real view rarely changes the apparent aspect by more than about 3x.
  if (r / flat > 3 || flat / r > 3) return flat
  return r
}

function quadVectors(q: Pt[]) {
  const m1 = [q[0][0], q[0][1], 1]
  const m2 = [q[1][0], q[1][1], 1]
  const m3 = [q[3][0], q[3][1], 1]
  const m4 = [q[2][0], q[2][1], 1]
  const k2d = dot(cross(m2, m4), m3)
  const k3d = dot(cross(m3, m4), m2)
  if (Math.abs(k2d) < 1e-9 || Math.abs(k3d) < 1e-9) return null
  const k2 = dot(cross(m1, m4), m3) / k2d
  const k3 = dot(cross(m1, m4), m2) / k3d
  return { n2: sub(m2.map((v) => v * k2), m1), n3: sub(m3.map((v) => v * k3), m1) }
}

/**
 * Focal length in pixels recovered from a quad that is a true rectangle on the wall, when it has two vanishing points
 * (Zhang and He). Null when the view is head-on or one-point, or the value is implausible.
 */
export function focalFromQuad(q: Pt[], imgW: number, imgH: number): number | null {
  const k = quadVectors(q)
  if (!k) return null
  const { n2, n3 } = k
  const u0 = imgW / 2
  const v0 = imgH / 2
  const denom = n2[2] * n3[2]
  // Nearly head-on: the vanishing points are far away and the focal length is not recoverable.
  if (Math.abs(denom) < 1e-4) return null
  const f2 =
    -(
      n2[0] * n3[0] - (n2[0] * n3[2] + n2[2] * n3[0]) * u0 + denom * u0 * u0 +
      (n2[1] * n3[1] - (n2[1] * n3[2] + n2[2] * n3[1]) * v0 + denom * v0 * v0)
    ) / denom
  if (!(f2 > 0)) return null
  const f = Math.sqrt(f2)
  const ref = Math.max(imgW, imgH)
  return f > 0.45 * ref && f < 2.5 * ref ? f : null
}

// ---- open edges ------------------------------------------------------------------------------

type V3 = [number, number, number]
const h3 = (p: Pt): V3 => [p[0], p[1], 1]
const x3 = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const pt3 = (v: V3): Pt | null => (Math.abs(v[2]) < 1e-12 ? null : [v[0] / v[2], v[1] / v[2]])
/** Signed side of p relative to line l (homogeneous). */
const side = (l: V3, p: Pt) => l[0] * p[0] + l[1] * p[1] + l[2]


/**
 * Which edges of the quad (top, right, bottom, left) lie along the photo border. Such an edge is not a line on the wall,
 * only where the picture stops, so it says nothing about the wall's perspective.
 */
export function borderEdges(q: Pt[], imgW: number, imgH: number, tolFrac = 0.012): [boolean, boolean, boolean, boolean] {
  const tx = imgW * tolFrac
  const ty = imgH * tolFrac
  const on = (a: Pt, b: Pt) =>
    (Math.abs(a[0]) < tx && Math.abs(b[0]) < tx) ||
    (Math.abs(a[0] - imgW) < tx && Math.abs(b[0] - imgW) < tx) ||
    (Math.abs(a[1]) < ty && Math.abs(b[1]) < ty) ||
    (Math.abs(a[1] - imgH) < ty && Math.abs(b[1] - imgH) < ty)
  return [on(q[0], q[1]), on(q[1], q[2]), on(q[2], q[3]), on(q[3], q[0])]
}

/**
 * Corners as placed by a visitor often sit on the photo's edge where the wall runs out of the picture. Those edges are
 * not wall lines, so taken literally they bend the tile rows. This replaces each such edge by the true wall line through
 * the same border region: horizontals meet at the wall's horizontal vanishing point, verticals at the vertical one, and
 * the two are at right angles for a camera with square pixels and the principal point at the centre. When one edge of
 * each pair is open, the camera is assumed level (no roll). The new edge passes through the outer of the two border
 * corners, so the tiles still reach the photo's edge; the new corners may lie outside the photo.
 * Returns the quad unchanged when nothing is open or the repair would be implausible.
 */
export function repairOpenEdges(q: Pt[], imgW: number, imgH: number, focalFrac = PHONE_FOCAL): Pt[] {
  const open = borderEdges(q, imgW, imgH)
  const [oT, oR, oB, oL] = open
  if (!open.some(Boolean)) return q
  if ((oT && oB) || (oL && oR)) return q
  const f = focalFrac * Math.max(imgW, imgH)
  const cx = imgW / 2
  const cy = imgH / 2
  // omega = K^-T K^-1 applied to a vanishing point gives the line of vanishing points at right angles to it.
  const polar = (v: V3): V3 => {
    const a = (v[0] - cx * v[2]) / (f * f)
    const b = (v[1] - cy * v[2]) / (f * f)
    return [a, b, -cx * a - cy * b + v[2]]
  }
  const [TL, TR, BR, BL] = q.map(h3)
  const lines = { T: x3(TL, TR), R: x3(TR, BR), B: x3(BR, BL), L: x3(BL, TL) }
  let vV: V3
  let vH: V3
  if (!oL && !oR) {
    vV = x3(lines.L, lines.R)
    vH = x3(oT ? lines.B : lines.T, polar(vV))
  } else if (!oT && !oB) {
    vH = x3(lines.T, lines.B)
    vV = x3(oL ? lines.R : lines.L, polar(vH))
  } else {
    // One open edge in each pair: assume a level camera, so verticals meet on the centre column.
    vV = x3(oL ? lines.R : lines.L, [1, 0, -cx])
    vH = x3(oT ? lines.B : lines.T, polar(vV))
  }
  const norm = (v: V3): V3 => {
    const n = Math.hypot(v[0], v[1], v[2]) || 1
    return [v[0] / n, v[1] / n, v[2] / n]
  }
  vV = norm(vV)
  vH = norm(vH)
  if (!vV.every(Number.isFinite) || !vH.every(Number.isFinite)) return q

  /** Line through vanishing point v and one of the edge's two ends, whichever keeps both ends inside the quad. */
  const throughOuter = (v: V3, a: Pt, b: Pt, inner: Pt): V3 => {
    const la = x3(v, h3(a))
    const lb = x3(v, h3(b))
    // la keeps b on the inner side (or on it): la is the outer line.
    const sIn = side(la, inner)
    return sIn * side(la, b) >= -1e-9 ? la : lb
  }
  const centre: Pt = [(q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4]
  const L = { ...lines }
  if (oT) L.T = throughOuter(vH, q[0], q[1], centre)
  if (oB) L.B = throughOuter(vH, q[3], q[2], centre)
  if (oL) L.L = throughOuter(vV, q[0], q[3], centre)
  if (oR) L.R = throughOuter(vV, q[1], q[2], centre)
  const c = [pt3(x3(L.T, L.L)), pt3(x3(L.T, L.R)), pt3(x3(L.B, L.R)), pt3(x3(L.B, L.L))]
  if (c.some((p) => !p)) return q
  const out = c as Pt[]
  const far = Math.max(imgW, imgH) * 3
  if (out.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x - cx) > far || Math.abs(y - cy) > far)) return q
  if (!isValidQuad(out, imgW, imgH)) return q
  return out
}
