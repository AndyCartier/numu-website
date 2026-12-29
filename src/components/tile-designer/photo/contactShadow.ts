/**
 * The soft, thin shadow where furniture brought forward, or the floor, meets the tiles. Drawn from the brush mask and
 * the wall's corners into the plate format's contact occlusion layer (v1.1): white = open wall.
 * Everything here runs in the browser; the result is a small data URL and nothing leaves the device.
 */
import { applyH, invert3, unitToQuad, type Pt } from './homography'

const LONG = 640
/** On the wall, in metres: how wide the shade round an object is, and how far its shadow falls away from the light. */
const SPREAD = 0.12, THROW = 0.12, FLOOR = 0.09

export type ShadowInput = {
  mask: HTMLCanvasElement | null
  w: number
  h: number
  quad: Pt[]
  widthM: number
  heightM: number
  azimuthDeg: number
  /** The light's direction was read from the photo or set by the visitor. Without it only the faint shade all round stays. */
  directed: boolean
}

/** Three box passes: close to a Gaussian, in time that does not grow with the radius. */
function soften(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  const r = Math.max(1, Math.round(radius))
  let a = src
  for (let pass = 0; pass < 6; pass++) {
    const across = pass % 2 === 0, n = across ? w : h, m = across ? h : w, step = across ? 1 : w, line = across ? w : 1
    const b = new Float32Array(w * h)
    for (let j = 0; j < m; j++) {
      const at = (i: number) => a[j * line + Math.min(n - 1, Math.max(0, i)) * step]
      let s = 0
      for (let i = -r; i <= r; i++) s += at(i)
      for (let i = 0; i < n; i++) {
        b[j * line + i * step] = s / (2 * r + 1)
        s += at(i + r + 1) - at(i - r)
      }
    }
    a = b
  }
  return a
}
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** The occlusion layer as a data URL, or null when there is nothing to shade. */
export function contactShadow({ mask, w, h, quad, widthM, heightM, azimuthDeg, directed }: ShadowInput): string | null {
  const H = unitToQuad(quad), Hinv = H && invert3(H)
  if (!H || !Hinv) return null
  const k = Math.min(1, LONG / Math.max(w, h)), W = Math.max(2, Math.round(w * k)), N = Math.max(2, Math.round(h * k))
  const c = document.createElement('canvas')
  c.width = W; c.height = N
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  // The floor line counts only where the photo shows it: a wall that runs out of the photo has no floor there.
  const floor = Math.max(quad[2][1], quad[3][1]) < h * 0.985
  if (!mask && !floor) return null
  const front = new Float32Array(W * N)
  if (mask) {
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(mask, 0, 0, W, N)
    const d = ctx.getImageData(0, 0, W, N).data
    for (let i = 0; i < W * N; i++) front[i] = d[4 * i] / 255
  }
  const side = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])
  const perM = (k * (side(quad[0], quad[1]) + side(quad[3], quad[2]))) / 2 / Math.max(0.5, widthM)
  const px = (m: number) => Math.min(0.045 * LONG, Math.max(0.004 * LONG, m * perM))
  const near = soften(front, W, N, px(SPREAD) / 2)
  const a = (azimuthDeg * Math.PI) / 180, dx = Math.round(Math.cos(a) * px(THROW)), dy = Math.round(-Math.sin(a) * px(THROW))
  const img = ctx.createImageData(W, N)
  for (let y = 0; y < N; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, n = near[i]
    let open = 1 - (directed ? 0.62 : 0.42) * Math.min(1, 2 * n)
    if (directed) open *= 1 - 0.55 * near[Math.min(N - 1, Math.max(0, y + dy)) * W + Math.min(W - 1, Math.max(0, x + dx))]
    // Well behind the object nothing shows: left open there, so the layer's own level stays that of open wall.
    open += (1 - open) * smooth(0.8, 0.98, n)
    if (floor) {
      const [u, v] = applyH(Hinv, (x + 0.5) / k, (y + 0.5) / k)
      if (u > -0.05 && u < 1.05 && v > 0.5 && v < 1.2) open *= 1 - (directed ? 0.55 : 0.35) * Math.exp((-Math.max(0, 1 - v) * heightM) / FLOOR)
    }
    img.data[4 * i] = img.data[4 * i + 1] = img.data[4 * i + 2] = Math.round(255 * open)
    img.data[4 * i + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return c.toDataURL('image/jpeg', 0.92)
}
