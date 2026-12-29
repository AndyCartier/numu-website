/**
 * Tile designer: tile outline and the closed three.js solid built from a heightfield.
 *
 * Conventions (shared with heightfield.ts and mouldCheck.ts):
 * - Millimetres in the data model, metres in the BufferGeometry.
 * - Tile centred at (0, 0). Square and rectangle: widthMm x heightMm.
 * - Hexagon: flat-top (flats at top and bottom). widthMm is the size across flats, which is the
 *   hexagon's VERTICAL extent; its horizontal extent is across corners = widthMm * 2 / sqrt(3).
 * - Outer corners are rounded to MOULD.edgeRadiusMm.
 */
import * as THREE from 'three'
import { gridOrigin, outlineSignedDistance, tileBounds, tileOutline } from './outline'
import type { Heightfield, SizeSpec } from './types'

export * from './outline'

type BVert = { x: number; y: number }

/**
 * Closed, indexed solid in metres. Back face at z = 0, flat slab of baseMm, relief toward +Z.
 * Top surface: heightfield grid cells clipped exactly against the (convex) outline, so boundary
 * vertices lie on the outline polygon and the edge is smooth, not stair-stepped.
 * Attributes: position, normal (smooth on the relief, hard at the top and bottom edges), uv (0..1 over the bounding box).
 * Hard edges use separate vertices, so the solid is closed by position (every welded edge is shared by two triangles).
 */
export function buildTileGeometry(hf: Heightfield, size: SizeSpec, opts?: { baseMm?: number }): THREE.BufferGeometry {
  const baseMm = Math.max(1, opts?.baseMm ?? 18)
  const { nx, ny, cellMm: c, data } = hf
  const { x0, y0 } = gridOrigin(hf)
  const bb = tileBounds(size)
  const minX = -bb.widthMm / 2
  const minY = -bb.heightMm / 2
  const sd = outlineSignedDistance(size)

  // Meshing polygon: the outline shrunk and nudged by a few microns so no edge or vertex sits exactly on a grid line.
  const shrink = 1 - 2.3e-6
  const poly = tileOutline(size).map(([x, y]) => [x * shrink + 1.7e-5, y * shrink + 1.1e-5] as [number, number])
  const m = poly.length

  const insidePoly = (x: number, y: number) => {
    for (let k = 0; k < m; k++) {
      const a = poly[k]
      const b = poly[(k + 1) % m]
      if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) <= 0) return false
    }
    return true
  }

  // 1. Grid nodes inside the polygon.
  const N = nx * ny
  const inside = new Uint8Array(N)
  for (let j = 0; j < ny; j++) {
    const y = y0 + j * c
    for (let i = 0; i < nx; i++) {
      const x = x0 + i * c
      const s = sd(x, y)
      inside[j * nx + i] = s < -3 ? 1 : s > 3 ? 0 : insidePoly(x, y) ? 1 : 0
    }
  }

  // 2. Boundary loop: polygon vertices plus every crossing with a grid line, in order.
  const B: BVert[] = []
  for (let k = 0; k < m; k++) {
    const a = poly[k]
    const b = poly[(k + 1) % m]
    B.push({ x: a[0], y: a[1] })
    const cr: { t: number; x: number; y: number }[] = []
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    if (Math.abs(dx) > 1e-12) {
      const lo = Math.min(a[0], b[0])
      const hi = Math.max(a[0], b[0])
      for (let i = Math.ceil((lo - x0) / c); x0 + i * c < hi; i++) {
        const X = x0 + i * c
        if (X <= lo) continue
        const t = (X - a[0]) / dx
        cr.push({ t, x: X, y: a[1] + dy * t })
      }
    }
    if (Math.abs(dy) > 1e-12) {
      const lo = Math.min(a[1], b[1])
      const hi = Math.max(a[1], b[1])
      for (let j = Math.ceil((lo - y0) / c); y0 + j * c < hi; j++) {
        const Y = y0 + j * c
        if (Y <= lo) continue
        const t = (Y - a[1]) / dy
        cr.push({ t, x: a[0] + dx * t, y: Y })
      }
    }
    cr.sort((p, q) => p.t - q.t)
    for (const p of cr) B.push({ x: p.x, y: p.y })
  }
  const nb = B.length

  // 3. Assign boundary vertices to every grid cell whose closed rectangle contains them.
  const cellsX = nx - 1
  const cellsY = ny - 1
  const cellMap = new Map<number, number[]>()
  const addTo = (ci: number, cj: number, v: number) => {
    if (ci < 0 || cj < 0 || ci >= cellsX || cj >= cellsY) return
    const key = cj * cellsX + ci
    const arr = cellMap.get(key)
    if (arr) arr.push(v)
    else cellMap.set(key, [v])
  }
  for (let v = 0; v < nb; v++) {
    const fx = (B[v].x - x0) / c
    const fy = (B[v].y - y0) / c
    const ci = Math.floor(fx)
    const cj = Math.floor(fy)
    const onX = Math.abs(fx - Math.round(fx)) < 1e-7
    const onY = Math.abs(fy - Math.round(fy)) < 1e-7
    const iL = onX ? Math.round(fx) - 1 : ci
    const iR = onX ? Math.round(fx) : ci
    const jB = onY ? Math.round(fy) - 1 : cj
    const jT = onY ? Math.round(fy) : cj
    addTo(iL, jB, v)
    if (iR !== iL) addTo(iR, jB, v)
    if (jT !== jB) {
      addTo(iL, jT, v)
      if (iR !== iL) addTo(iR, jT, v)
    }
  }

  // 4. Vertex buffers.
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  const pushV = (x: number, y: number, zMm: number, n0: number, n1: number, n2: number) => {
    pos.push(x / 1000, y / 1000, zMm / 1000)
    nor.push(n0, n1, n2)
    uv.push((x - minX) / bb.widthMm, (y - minY) / bb.heightMm)
    return pos.length / 3 - 1
  }
  const ext = hf.continuation
  const H = (i: number, j: number) => ext
    ? ext.data[(j + ext.pad) * (nx + 2 * ext.pad) + i + ext.pad]
    : data[j * nx + i]
  const sample = (x: number, y: number) => {
    const u = (x - x0) / c, v = (y - y0) / c
    const i = Math.floor(u), j = Math.floor(v)
    const a = u - i, b = v - j
    return (1 - b) * ((1 - a) * H(i, j) + a * H(i + 1, j))
      + b * ((1 - a) * H(i, j + 1) + a * H(i + 1, j + 1))
  }
  const nodeVert = new Int32Array(N).fill(-1)
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      if (!inside[k]) continue
      const hxp = i < nx - 1 ? H(i + 1, j) : H(i, j)
      const hxm = i > 0 ? H(i - 1, j) : H(i, j)
      const hyp = j < ny - 1 ? H(i, j + 1) : H(i, j)
      const hym = j > 0 ? H(i, j - 1) : H(i, j)
      const gx = (hxp - hxm) / ((i > 0 && i < nx - 1 ? 2 : 1) * c)
      const gy = (hyp - hym) / ((j > 0 && j < ny - 1 ? 2 : 1) * c)
      const l = Math.sqrt(gx * gx + gy * gy + 1)
      nodeVert[k] = pushV(x0 + i * c, y0 + j * c, baseMm + data[k], -gx / l, -gy / l, 1 / l)
    }
  }
  const topB = new Int32Array(nb)
  const rim = new Float64Array(nb)
  for (let v = 0; v < nb; v++) {
    const { x, y } = B[v]
    rim[v] = baseMm + (ext ? sample(x, y) : 0)
    const dx = ext ? (sample(x + c, y) - sample(x - c, y)) / (2 * c) : 0
    const dy = ext ? (sample(x, y + c) - sample(x, y - c)) / (2 * c) : 0
    const length = Math.hypot(dx, dy, 1)
    topB[v] = pushV(x, y, rim[v], -dx / length, -dy / length, 1 / length)
  }

  // 5. Top surface triangles.
  const cand: { v: number; x: number; y: number; a: number }[] = []
  for (let cj = 0; cj < cellsY; cj++) {
    for (let ci = 0; ci < cellsX; ci++) {
      const k00 = cj * nx + ci
      const k10 = k00 + 1
      const k01 = k00 + nx
      const k11 = k01 + 1
      const bl = cellMap.get(cj * cellsX + ci)
      if (!bl) {
        if (inside[k00] && inside[k10] && inside[k01] && inside[k11]) {
          if (Math.abs(data[k00] - data[k11]) <= Math.abs(data[k10] - data[k01])) {
            idx.push(nodeVert[k00], nodeVert[k10], nodeVert[k11], nodeVert[k00], nodeVert[k11], nodeVert[k01])
          } else {
            idx.push(nodeVert[k00], nodeVert[k10], nodeVert[k01], nodeVert[k10], nodeVert[k11], nodeVert[k01])
          }
        }
        continue
      }
      cand.length = 0
      const X = x0 + ci * c
      const Y = y0 + cj * c
      if (inside[k00]) cand.push({ v: nodeVert[k00], x: X, y: Y, a: 0 })
      if (inside[k10]) cand.push({ v: nodeVert[k10], x: X + c, y: Y, a: 0 })
      if (inside[k11]) cand.push({ v: nodeVert[k11], x: X + c, y: Y + c, a: 0 })
      if (inside[k01]) cand.push({ v: nodeVert[k01], x: X, y: Y + c, a: 0 })
      for (const b of bl) cand.push({ v: topB[b], x: B[b].x, y: B[b].y, a: 0 })
      if (cand.length < 3) continue
      let cx = 0
      let cy = 0
      for (const p of cand) {
        cx += p.x
        cy += p.y
      }
      cx /= cand.length
      cy /= cand.length
      for (const p of cand) p.a = Math.atan2(p.y - cy, p.x - cx)
      cand.sort((p, q) => p.a - q.a)
      for (let t = 1; t < cand.length - 1; t++) idx.push(cand[0].v, cand[t].v, cand[t + 1].v)
    }
  }

  // 6. Side walls (own vertices, outward normals) and back face.
  const sideTop = new Int32Array(nb)
  const sideBot = new Int32Array(nb)
  for (let v = 0; v < nb; v++) {
    const p = B[(v - 1 + nb) % nb]
    const q = B[(v + 1) % nb]
    let ex = q.x - p.x
    let ey = q.y - p.y
    const l = Math.hypot(ex, ey) || 1
    ex /= l
    ey /= l
    sideTop[v] = pushV(B[v].x, B[v].y, rim[v], ey, -ex, 0)
    sideBot[v] = pushV(B[v].x, B[v].y, 0, ey, -ex, 0)
  }
  for (let v = 0; v < nb; v++) {
    const w = (v + 1) % nb
    idx.push(sideTop[v], sideBot[v], sideBot[w], sideTop[v], sideBot[w], sideTop[w])
  }
  const botB = new Int32Array(nb)
  for (let v = 0; v < nb; v++) botB[v] = pushV(B[v].x, B[v].y, 0, 0, 0, -1)
  const centre = pushV(0, 0, 0, 0, 0, -1)
  for (let v = 0; v < nb; v++) idx.push(centre, botB[(v + 1) % nb], botB[v])

  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3))
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2))
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1))
  if (hf.turnDeg) g.userData.turnDeg = hf.turnDeg
  g.computeBoundingBox()
  g.computeBoundingSphere()
  return g
}
