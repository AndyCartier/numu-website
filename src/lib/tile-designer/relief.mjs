// Tile relief: turns a design (plain settings) into a height field that a one-part mould can release,
// then into a mesh for the screen or an STL for the workshop. No dependencies. Units are millimetres.

const R3 = Math.sqrt(3)
const hexR = 400 / R3
const rect = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]

// a and b are the repeat vectors of the wall lattice; poly is the outline, counter-clockwise.
export const SHAPES = {
  square: { name: 'Square', size: '400 × 400 mm', w: 400, h: 400, a: [400, 0], b: [0, 400], nx: 200, ny: 200, poly: rect(400, 400), area: 0.16, turns: 4 },
  hexagon: { name: 'Hexagon', size: '400 mm across', w: 400, h: 2 * hexR, a: [400, 0], b: [200, 200 * R3], nx: 200, ny: 200, poly: [0, 1, 2, 3, 4, 5].map(i => { const t = Math.PI / 6 + i * Math.PI / 3; return [hexR * Math.cos(t), hexR * Math.sin(t)] }), area: 0.08 * R3, turns: 6 },
  plank: { name: 'Plank', size: '600 × 200 mm', w: 600, h: 200, a: [600, 0], b: [0, 200], nx: 300, ny: 100, poly: rect(600, 200), area: 0.12, turns: 2 },
}

// Provisional mould limits. NUMU replaces these with its own measured values; every design obeys them.
export const LIMITS = {
  base: 20,        // solid thickness behind the relief
  maxRelief: 40,   // tallest relief
  minDraft: 15,    // smallest wall angle from the pull direction, degrees
  depthToPitch: 0.55, // relief may not be deeper than this share of the feature spacing
  edge: 4,         // rounded edge radius
}

export const PATTERNS = {
  cells: { name: 'Cells', family: 'Organic', density: [2, 8], vary: 'Irregularity', start: { density: 4, depth: 26, soft: 20, vary: 70 } },
  hyphae: { name: 'Hyphae', family: 'Organic', density: [2, 7], vary: 'Irregularity', start: { density: 4, depth: 24, soft: 25, vary: 85 } },
  gills: { name: 'Gills', family: 'Organic', density: [2, 8], vary: 'Centre to corner', start: { density: 4, depth: 20, soft: 15, vary: 100 } },
  facets: { name: 'Facets', family: 'Geometric', density: [2, 8], vary: 'Tilt', start: { density: 4, depth: 30, soft: 0, vary: 60 } },
  flutes: { name: 'Flutes', family: 'Geometric', density: [3, 12], vary: 'Rhythm', start: { density: 8, depth: 22, soft: 5, vary: 45 } },
  star: { name: 'Star', family: 'Geometric', density: [1, 4], vary: 'Inner star', start: { density: 2, depth: 22, soft: 10, vary: 50 } },
}

const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x) }
const mod = (a, n) => ((a % n) + n) % n
function hash(i, j, k, seed) {
  let h = Math.imul(i + 11, 374761393) ^ Math.imul(j + 37, 668265263) ^ Math.imul(k + 5, 2147483647) ^ Math.imul(seed + 101, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1103515245); h ^= h >>> 16
  h = Math.imul(h, 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296
}

// Features along each repeat vector, and the spacing that sets how deep the relief may go.
function counts(d) {
  const s = SHAPES[d.shape], n = d.density
  let nx = Math.max(1, Math.round(n * s.w / 400)), ny = Math.max(1, Math.round(n * Math.hypot(...s.b) / 400))
  if ((d.pattern === 'cells' || d.pattern === 'hyphae') && d.shape !== 'hexagon') ny = Math.max(2, 2 * Math.round(ny / 2))
  return [nx, ny]
}
export function pitch(d) {
  const [nx, ny] = counts(d), s = SHAPES[d.shape], px = s.w / nx, py = Math.hypot(...s.b) / ny
  if (d.pattern === 'gills') return 2 * Math.PI * 190 / (d.density * 12)
  if (d.pattern === 'flutes') return px * (1 - 0.45 * d.vary / 100)
  if (d.pattern === 'star') return Math.min(px, py) * 0.5
  return Math.min(px, py)
}
export const depthCap = d => Math.max(6, Math.min(LIMITS.maxRelief, Math.round(pitch(d) * LIMITS.depthToPitch)))

export function relief(d, scale = 1) {
  const sh = SHAPES[d.shape], NX = Math.round(sh.nx * scale), NY = Math.round(sh.ny * scale), [ax, ay] = sh.a, [bx, by] = sh.b
  const [nx, ny] = counts(d), v = d.vary / 100, seed = d.seed, P = pitch(d)
  let H = new Float32Array(NX * NY)
  const real = (s, t) => [s * ax + t * bx, s * ay + t * by]
  const straight = d.shape !== 'hexagon'

  // Seeds for the grown patterns, one per lattice cell, repeating across the tile edge.
  const site = (i, j) => {
    const wi = mod(i, nx), wj = mod(j, ny), stagger = straight && mod(j, 2) ? 0.5 : 0
    return [(i + 0.5 + stagger + (hash(wi, wj, 1, seed) - 0.5) * v * 0.95) / nx, (j + 0.5 + (hash(wi, wj, 2, seed) - 0.5) * v * 0.95) / ny, hash(wi, wj, 3, seed)]
  }
  const sites = {}
  if (d.pattern === 'cells' || d.pattern === 'hyphae')
    for (let j = -3; j < ny + 3; j++) for (let i = -3; i < nx + 3; i++) sites[i + ',' + j] = [...real(...site(i, j)), site(i, j)[2]]

  const near = (s, t) => { // offset in mm from the nearest tile centre
    let best = 1e9, bp
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const [x, y] = real(s - 0.5 + i, t - 0.5 + j), q = x * x + y * y
      if (q < best - 1e-6) { best = q; bp = [x, y] }
    }
    return bp
  }
  const corner = sh.poly[2]

  const fn = {
    cells(s, t) {
      const [f1, f2, k] = twoNearest(s, t), x = clamp((f2 - f1) / (P * 0.95))
      return Math.sqrt(1 - (1 - x) * (1 - x)) * (1 - 0.4 * v * k)
    },
    hyphae(s, t) {
      const [f1, f2, k] = twoNearest(s, t), e = (f2 - f1) / 2, w = P * 0.13 + 3
      return Math.exp(-(e / w) * (e / w)) + 0.16 * (1 - Math.exp(-((f1 / (P * 0.35)) ** 2))) * k
    },
    gills(s, t) {
      const [x, y] = near(s, t), dx = x - corner[0] * v, dy = y - corner[1] * v
      const r = Math.hypot(dx, dy), th = Math.atan2(dy, dx), m = d.density * 12, half = m / 2
      const long = 0.5 + 0.5 * Math.cos(th * half), short = 0.5 + 0.5 * Math.cos(th * half + Math.PI)
      const from = 110 + 60 * v, grow = smooth(from, from + 90, r)
      return Math.max(Math.pow(long, 1 + grow), 0.85 * grow * Math.pow(short, 2)) * smooth(0, 60, r) * (0.75 + 0.25 * smooth(0, 240, r))
    },
    facets(s, t) {
      const u = s * nx, w = t * ny, i = Math.floor(u), j = Math.floor(w), fx = u - i, fy = w - j
      const cx = 0.5 + (hash(mod(i, nx), mod(j, ny), 4, seed) - 0.5) * v * 0.8, cy = 0.5 + (hash(mod(i, nx), mod(j, ny), 5, seed) - 0.5) * v * 0.8
      const top = 1 - 0.45 * v * hash(mod(i, nx), mod(j, ny), 6, seed)
      return Math.min(fx < cx ? fx / cx : (1 - fx) / (1 - cx), fy < cy ? fy / cy : (1 - fy) / (1 - cy)) * top
    },
    flutes(s, t) {
      const u = s * nx, w = u + v * 0.62 * nx / (2 * Math.PI) * Math.sin(2 * Math.PI * (s + seed / 1000))
      return Math.abs(Math.sin(Math.PI * w))
    },
    star(s, t) {
      let best = 1e9, p
      const u = s * nx - nx / 2, w = t * ny - ny / 2, iu = Math.floor(u), jw = Math.floor(w)
      for (let i = 0; i <= 1; i++) for (let j = 0; j <= 1; j++) {
        const [x, y] = real((u - iu - i) / nx, (w - jw - j) / ny), q = x * x + y * y
        if (q < best) { best = q; p = [x, y] }
      }
      const c = Math.min(sh.w / nx, Math.hypot(bx, by) / ny), dist = starSdf(p[0], p[1], straight)
      const outer = c * (straight ? 0.335 : 0.27), inner = outer * (0.25 + 0.5 * v)
      const body = smooth(-1, 1, (outer - dist) / (c * 0.05)), cut = smooth(-1, 1, (inner - dist) / (c * 0.05))
      return body * 0.72 + cut * 0.28 + 0.12 * (1 - body) * smooth(outer, c * 0.6, dist)
    },
  }[d.pattern]

  function twoNearest(s, t) {
    const [x, y] = real(s, t), ci = Math.floor(s * nx), cj = Math.floor(t * ny)
    let f1 = 1e18, f2 = 1e18, k = 0
    for (let j = cj - 2; j <= cj + 2; j++) for (let i = ci - 2; i <= ci + 2; i++) {
      const q = sites[i + ',' + j]; if (!q) continue
      const e = (q[0] - x) ** 2 + (q[1] - y) ** 2
      if (e < f1) { f2 = f1; f1 = e; k = q[2] } else if (e < f2) f2 = e
    }
    return [Math.sqrt(f1), Math.sqrt(f2), k]
  }

  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) H[j * NX + i] = fn((i + 0.5) / NX, (j + 0.5) / NY)
  const cell = sh.w / NX
  H = blur(H, NX, NY, Math.round(d.soft / 100 * Math.min(P * 0.22, 26) / cell))
  let lo = 1e9, hi = -1e9
  for (const h of H) { if (h < lo) lo = h; if (h > hi) hi = h }
  const depth = Math.min(d.depth, depthCap(d)), k = depth / Math.max(1e-6, hi - lo)
  for (let i = 0; i < H.length; i++) H[i] = (H[i] - lo) * k

  // Flat landing around the edge, so each tile reads as its own object.
  if (d.edge === 'flat') for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const p = near((i + 0.5) / NX, (j + 0.5) / NY)
    H[j * NX + i] *= smooth(12, 46, inset(sh.poly, p[0], p[1]))
  }
  // Tighten until the measured wall angle obeys the limit, because the grid only approximates true distance.
  let draft = steepest(H, NX, NY, sh)
  for (let deg = LIMITS.minDraft; draft < LIMITS.minDraft && deg < 45; deg += 1.5) {
    limitSlope(H, NX, NY, [ax / NX, ay / NX], [bx / NY, by / NY], 1 / Math.tan(deg * Math.PI / 180))
    draft = steepest(H, NX, NY, sh)
  }

  const inv = 1 / (ax * by - ay * bx)
  const at = (x, y) => { // relief height at a point of the tile, in mm from its centre
    const s = (x * by - y * bx) * inv + 0.5, t = (y * ax - x * ay) * inv + 0.5
    const u = s * NX - 0.5, w = t * NY - 0.5, i = Math.floor(u), j = Math.floor(w), f = u - i, g = w - j
    const i0 = mod(i, NX), i1 = mod(i + 1, NX), j0 = mod(j, NY) * NX, j1 = mod(j + 1, NY) * NX
    return (H[j0 + i0] * (1 - f) + H[j0 + i1] * f) * (1 - g) + (H[j1 + i0] * (1 - f) + H[j1 + i1] * f) * g
  }
  const R = LIMITS.edge
  const height = (x, y) => {
    const e = clamp(inset(sh.poly, x, y), 0, R)
    return LIMITS.base + at(x, y) - (R - Math.sqrt(R * R - (R - e) * (R - e)))
  }
  let top = 0, sum = 0; for (const h of H) { if (h > top) top = h; sum += h }
  return { shape: sh, height, H, NX, NY, relief: top, mean: sum / H.length, draft }
}

function starSdf(x, y, eight) {
  if (eight) {
    const q = Math.SQRT1_2
    return Math.min(Math.max(Math.abs(x), Math.abs(y)), Math.max(Math.abs((x + y) * q), Math.abs((x - y) * q)))
  }
  const h = R3 / 2, a = Math.max(y, h * x - y / 2, -h * x - y / 2), b = Math.max(-y, h * x + y / 2, -h * x + y / 2)
  return Math.min(a, b)
}
export function inset(poly, x, y) { // distance to the outline, positive inside
  let m = 1e9
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length], l = Math.hypot(x1 - x0, y1 - y0)
    m = Math.min(m, ((x1 - x0) * (y - y0) - (y1 - y0) * (x - x0)) / l)
  }
  return m
}
function blur(H, NX, NY, r) {
  if (r < 1) return H
  for (let pass = 0; pass < 2; pass++) for (const row of [true, false]) {
    const out = new Float32Array(H.length), n = row ? NX : NY, m = row ? NY : NX, w = 2 * r + 1
    const id = row ? (j, i) => j * NX + i : (j, i) => i * NX + j
    for (let j = 0; j < m; j++) {
      let s = 0; for (let i = -r; i <= r; i++) s += H[id(j, mod(i, n))]
      for (let i = 0; i < n; i++) { out[id(j, i)] = s / w; s += H[id(j, mod(i + r + 1, n))] - H[id(j, mod(i - r, n))] }
    }
    H = out
  }
  return H
}
// Lowers any wall steeper than the limit until it releases (a two-sweep distance pass, repeated for the wrap).
function limitSlope(H, NX, NY, a, b, max) {
  const L = Math.hypot(...a) * max, U = Math.hypot(...b) * max, D1 = Math.hypot(a[0] + b[0], a[1] + b[1]) * max, D2 = Math.hypot(a[0] - b[0], a[1] - b[1]) * max
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < NY; j++) { const q = j * NX, p = mod(j - 1, NY) * NX
      for (let i = 0; i < NX; i++) { const l = i ? i - 1 : NX - 1, r = i + 1 < NX ? i + 1 : 0
        H[q + i] = Math.min(H[q + i], H[q + l] + L, H[p + i] + U, H[p + l] + D1, H[p + r] + D2) } }
    for (let j = NY - 1; j >= 0; j--) { const q = j * NX, p = mod(j + 1, NY) * NX
      for (let i = NX - 1; i >= 0; i--) { const l = i ? i - 1 : NX - 1, r = i + 1 < NX ? i + 1 : 0
        H[q + i] = Math.min(H[q + i], H[q + r] + L, H[p + i] + U, H[p + r] + D1, H[p + l] + D2) } }
  }
}
function steepest(H, NX, NY, sh) { // smallest wall angle from the pull direction, in degrees
  const a = [sh.a[0] / NX, sh.a[1] / NX], b = [sh.b[0] / NY, sh.b[1] / NY], det = a[0] * b[1] - a[1] * b[0]
  let m = 0
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const h = H[j * NX + i], da = H[j * NX + mod(i + 1, NX)] - h, db = H[mod(j + 1, NY) * NX + i] - h
    const gx = (da * b[1] - db * a[1]) / det, gy = (db * a[0] - da * b[0]) / det
    m = Math.max(m, gx * gx + gy * gy)
  }
  return 90 - Math.atan(Math.sqrt(m)) * 180 / Math.PI
}

// Mesh of one tile: relief, rounded edge and sides. step is the target spacing in mm.
export function mesh(rel, step, back = false) {
  const { shape: sh, height } = rel, pos = [], idx = [], loop = [], R = LIMITS.edge
  if (sh.poly.length === 4) {
    const ticks = w => { const n = Math.max(2, Math.round((w - 2 * R) / step)), t = [0, R * 0.3]; for (let i = 0; i <= n; i++) t.push(R + (w - 2 * R) * i / n); t.push(w - R * 0.3, w); return t.map(x => x - w / 2) }
    const X = ticks(sh.w), Y = ticks(sh.h), n = X.length, m = Y.length
    for (const y of Y) for (const x of X) pos.push(x, y)
    for (let j = 0; j < m - 1; j++) for (let i = 0; i < n - 1; i++) { const q = j * n + i; idx.push(q, q + 1, q + n + 1, q, q + n + 1, q + n) }
    for (let i = 0; i < n - 1; i++) loop.push(i)
    for (let j = 0; j < m - 1; j++) loop.push(j * n + n - 1)
    for (let i = n - 1; i > 0; i--) loop.push((m - 1) * n + i)
    for (let j = m - 1; j > 0; j--) loop.push(j * n)
  } else {
    const n = Math.max(4, Math.round((hexR - R) / step)), apothem = 200, rings = []
    for (let k = 0; k <= n; k++) rings.push([k, (apothem - R) / apothem * k / n])
    rings.push([n, (apothem - R * 0.3) / apothem], [n, 1])
    const start = []
    for (const [c, s] of rings) {
      start.push(pos.length / 2)
      if (!c) { pos.push(0, 0); continue }
      for (let e = 0; e < 6; e++) for (let i = 0; i < c; i++) { const p = sh.poly[e], q = sh.poly[(e + 1) % 6], f = i / c; pos.push(s * (p[0] + (q[0] - p[0]) * f), s * (p[1] + (q[1] - p[1]) * f)) }
    }
    for (let r = 0; r + 1 < rings.length; r++) {
      const c = rings[r][0], c1 = rings[r + 1][0], A = start[r], B = start[r + 1]
      const ia = i => c ? A + mod(i, 6 * c) : A, ib = i => B + mod(i, 6 * c1)
      for (let e = 0; e < 6; e++) for (let i = 0; i < c1; i++) {
        const o = e * c + i, p = e * c1 + i
        if (c1 > c) { idx.push(ib(p), ib(p + 1), ia(o)); if (i < c) idx.push(ia(o), ib(p + 1), ia(o + 1)) }
        else idx.push(ia(o), ib(p), ib(p + 1), ia(o), ib(p + 1), ia(o + 1))
      }
    }
    const last = start[start.length - 1]; for (let i = 0; i < 6 * n; i++) loop.push(last + i)
  }
  const n = pos.length / 2, L = loop.length, total = n + 2 * L + (back ? 1 : 0)
  const P = new Float32Array(total * 3), N = new Float32Array(total * 3), UV = new Float32Array(total * 2), e = 1.5
  for (let i = 0; i < n; i++) {
    const x = pos[2 * i], y = pos[2 * i + 1]
    P.set([x, y, height(x, y)], 3 * i); UV.set([x / 180, y / 180], 2 * i)
    const gx = (height(x + e, y) - height(x - e, y)) / (2 * e), gy = (height(x, y + e) - height(x, y - e)) / (2 * e), l = Math.hypot(gx, gy, 1)
    N.set([-gx / l, -gy / l, 1 / l], 3 * i)
  }
  for (let i = 0; i < L; i++) {
    const v = loop[i], p = loop[mod(i - 1, L)], q = loop[mod(i + 1, L)], x = P[3 * v], y = P[3 * v + 1], z = P[3 * v + 2]
    let nx = P[3 * q + 1] - P[3 * p + 1], ny = P[3 * p] - P[3 * q]; const l = Math.hypot(nx, ny); nx /= l; ny /= l
    P.set([x, y, z], 3 * (n + i)); P.set([x, y, 0], 3 * (n + L + i))
    N.set([nx, ny, 0], 3 * (n + i)); N.set([nx, ny, 0], 3 * (n + L + i))
    UV.set([(x + y) / 180, z / 180], 2 * (n + i)); UV.set([(x + y) / 180, 0], 2 * (n + L + i))
    const j = (i + 1) % L; idx.push(n + i, n + L + i, n + L + j, n + i, n + L + j, n + j)
    if (back) idx.push(total - 1, n + L + j, n + L + i)
  }
  return { position: P, normal: N, uv: UV, index: total > 65535 ? new Uint32Array(idx) : new Uint16Array(idx) }
}

// Binary STL of the tile positive at true size, closed and ready for the mould workflow.
export function stl(rel, step = 2) {
  const { position: P, index: I } = mesh(rel, step, true), n = I.length / 3, out = new DataView(new ArrayBuffer(84 + 50 * n))
  out.setUint32(80, n, true)
  for (let t = 0; t < n; t++) {
    const v = [0, 1, 2].map(k => [0, 1, 2].map(c => P[3 * I[3 * t + k] + c])), o = 84 + 50 * t
    const u = [0, 1, 2].map(c => v[1][c] - v[0][c]), w = [0, 1, 2].map(c => v[2][c] - v[0][c])
    const m = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...m) || 1
    m.forEach((x, c) => out.setFloat32(o + 4 * c, x / l, true))
    v.forEach((p, k) => p.forEach((x, c) => out.setFloat32(o + 12 + 12 * k + 4 * c, x, true)))
  }
  return out.buffer
}

// Where every tile of a wall field goes: centre in mm from the middle of the field, and turn in radians.
export function field(d, cols, rows) {
  const sh = SHAPES[d.shape], g = d.gap, out = [], dx = sh.w + g, dy = d.shape === 'hexagon' ? 200 * R3 * (400 + g) / 400 : sh.h + g, step = 2 * Math.PI / sh.turns
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const shift = d.shape === 'hexagon' || (d.shape === 'plank' && d.layout !== 'same') ? (r % 2) * 0.5 - 0.25 : 0
    let k = 0
    if (d.layout === 'turned') k = d.shape === 'square' ? [[0, 1], [3, 2]][r % 2][c % 2] : d.shape === 'hexagon' ? 2 * ((c + (r % 2 ? 2 : 0)) % 3) : (r + c) % 2
    if (d.layout === 'scattered') k = Math.floor(hash(c, r, 9, d.seed) * sh.turns)
    out.push({ x: (c - (cols - 1) / 2 + (rows > 1 ? shift : 0)) * dx, y: (r - (rows - 1) / 2) * dy, turn: k * step, tone: hash(c, r, 12, d.seed) })
  }
  return out
}
export function fieldSize(d, cols, rows) {
  if (!cols || !rows) return [0, 0]
  const sh = SHAPES[d.shape], hex = d.shape === 'hexagon', dy = hex ? 200 * R3 * (400 + d.gap) / 400 : sh.h + d.gap
  const shifted = rows > 1 && (hex || (d.shape === 'plank' && d.layout !== 'same')) ? 0.5 : 0
  return [(cols + shifted) * (sh.w + d.gap) - d.gap, (rows - 1) * dy + sh.h]
}
export function maxField(d, w, h) { // largest whole-tile field for a wall in mm
  const [width, height] = fieldSize(d, 1, 1)
  if (width > w || height > h) return [0, 0]
  const cols = Math.floor((w + d.gap) / (width + d.gap))
  const rows = 1 + Math.floor((h - height) / (fieldSize(d, 1, 2)[1] - height))
  const staggeredCols = cols - Number(fieldSize(d, cols, rows)[0] > w)
  return staggeredCols * rows > cols ? [staggeredCols, rows] : [cols, 1]
}

// Short design code: every setting in one number, so a design can be reopened from a message.
const ORDER = [['shape', Object.keys(SHAPES)], ['pattern', Object.keys(PATTERNS)], ['density', 13], ['depth', 41], ['soft', 101], ['vary', 101], ['seed', 1000], ['edge', ['run', 'flat']], ['finish', ['ivory', 'rust', 'dark']], ['gap', 13], ['layout', ['same', 'turned', 'scattered']]]
export function encode(d) {
  let n = 0n
  for (const [k, set] of ORDER) n = n * BigInt(Array.isArray(set) ? set.length : set) + BigInt(Array.isArray(set) ? set.indexOf(d[k]) : d[k])
  const s = n.toString(36).toUpperCase().padStart(10, '0'), sum = [...s].reduce((a, c, i) => (a + parseInt(c, 36) * (i + 3)) % 36, 0).toString(36).toUpperCase()
  return (s + sum).match(/.{1,4}/g).join('-')
}
export function decode(code) {
  const s = String(code).toUpperCase().replace(/[^0-9A-Z]/g, ''); if (s.length < 8 || s.length > 13) return null
  const body = s.slice(0, -1), sum = [...body].reduce((a, c, i) => (a + parseInt(c, 36) * (i + 3)) % 36, 0).toString(36).toUpperCase()
  if (sum !== s.slice(-1)) return null
  let n = 0n; for (const c of body) n = n * 36n + BigInt(parseInt(c, 36))
  const d = {}
  for (const [k, set] of [...ORDER].reverse()) { const m = BigInt(Array.isArray(set) ? set.length : set), r = Number(n % m); n /= m; d[k] = Array.isArray(set) ? set[r] : r }
  const [lo, hi] = PATTERNS[d.pattern].density
  if (n > 0n || d.density < lo || d.density > hi || d.depth < 6) return null
  return Object.fromEntries(ORDER.map(([k]) => [k, d[k]]))
}
