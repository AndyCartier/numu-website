/**
 * Camera from a wall plate: the homography from the wall plane (metres) to the photo (pixels), the focal length
 * (given, or estimated from the corners), and the camera pose, as a three.js PerspectiveCamera.
 * Wall plane coordinates: X right 0..W, Y up 0..H, z towards the camera. Image: x right, y down, principal point at the centre.
 */
import * as T from 'three'
import type { PlatePoint } from '@/lib/tile-designer/plate'

type M3 = number[] // row-major 3x3

/** 3x3 homography mapping src[i] to dst[i] (4 points), by solving the 8x8 linear system. Null if degenerate. */
export function homography(src: PlatePoint[], dst: PlatePoint[]): M3 | null {
  const A: number[][] = []
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i]
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u])
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v])
  }
  for (let c = 0; c < 8; c++) {
    let p = c
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r
    if (Math.abs(A[p][c]) < 1e-12) return null
    ;[A[c], A[p]] = [A[p], A[c]]
    for (let r = 0; r < 8; r++) {
      if (r === c) continue
      const f = A[r][c] / A[c][c]
      for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k]
    }
  }
  const h = A.map((row, i) => row[8] / row[i])
  return [...h, 1]
}

export function applyH(H: M3, x: number, y: number): PlatePoint {
  const w = H[6] * x + H[7] * y + H[8]
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]
}

/** Focal length in pixels from the right-angle and equal-scale constraints of a planar rectangle. */
export function estimateFocal(H: M3, cx: number, cy: number, longSide: number): number {
  const col = (j: number) => [H[j] - cx * H[6 + j], H[3 + j] - cy * H[6 + j], H[6 + j]]
  const [a1, b1, c1] = col(0), [a2, b2, c2] = col(1)
  const est: number[] = []
  const o = -(a1 * a2 + b1 * b2) / (c1 * c2)
  if (Number.isFinite(o) && o > 0 && Math.abs(c1 * c2) > 1e-14) est.push(Math.sqrt(o))
  const e = (a2 * a2 + b2 * b2 - a1 * a1 - b1 * b1) / (c1 * c1 - c2 * c2)
  if (Number.isFinite(e) && e > 0 && Math.abs(c1 * c1 - c2 * c2) > 1e-14) est.push(Math.sqrt(e))
  const ok = est.filter(f => f > 0.35 * longSide && f < 4 * longSide)
  return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : 0.72 * longSide
}

export type SolvedCamera = { camera: T.PerspectiveCamera; H: M3; focalPx: number }

/** Solve the camera for a plate at its full image size. */
export function solveCamera(corners: PlatePoint[], widthM: number, heightM: number, imgW: number, imgH: number, verticalFovDeg?: number): SolvedCamera | null {
  const wallPts: PlatePoint[] = [[0, heightM], [widthM, heightM], [widthM, 0], [0, 0]]
  const H = homography(wallPts, corners)
  if (!H) return null
  const cx = imgW / 2, cy = imgH / 2
  const f = verticalFovDeg ? imgH / 2 / Math.tan((verticalFovDeg * Math.PI) / 360) : estimateFocal(H, cx, cy, Math.max(imgW, imgH))
  // K^-1 H = lambda [r1 r2 t]
  const m = (j: number) => new T.Vector3((H[j] - cx * H[6 + j]) / f, (H[3 + j] - cy * H[6 + j]) / f, H[6 + j])
  const m1 = m(0), m2 = m(1), m3 = m(2)
  let lambda = 2 / (m1.length() + m2.length())
  if (m3.z * lambda < 0) lambda = -lambda
  const r1 = m1.clone().multiplyScalar(lambda).normalize()
  let r2 = m2.clone().multiplyScalar(lambda)
  r2 = r2.sub(r1.clone().multiplyScalar(r1.dot(r2))).normalize()
  const r3 = new T.Vector3().crossVectors(r1, r2)
  const t = m3.multiplyScalar(lambda)
  // World to OpenCV camera, then flip y and z for three.js.
  const view = new T.Matrix4().set(
    r1.x, r2.x, r3.x, t.x,
    -r1.y, -r2.y, -r3.y, -t.y,
    -r1.z, -r2.z, -r3.z, -t.z,
    0, 0, 0, 1,
  )
  const world = view.clone().invert()
  const camera = new T.PerspectiveCamera((2 * Math.atan(imgH / 2 / f) * 180) / Math.PI, imgW / imgH, 0.05, 80)
  world.decompose(camera.position, camera.quaternion, camera.scale)
  camera.updateMatrixWorld(true)
  camera.updateProjectionMatrix()
  return { camera, H, focalPx: f }
}

/** True if p lies inside the convex quad q. */
export function insideQuad(q: PlatePoint[], x: number, y: number) {
  let sign = 0
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = q[i], [bx, by] = q[(i + 1) % 4]
    const c = (bx - ax) * (y - ay) - (by - ay) * (x - ax)
    if (c !== 0) { if (sign && Math.sign(c) !== sign) return false; sign = Math.sign(c) }
  }
  return true
}
