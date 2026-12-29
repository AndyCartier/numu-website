/**
 * Soft brush mask for "Bring things forward". Opaque greyscale, same framing as the photo:
 * white = the original photo shows in front of the tiles, black = tiles show.
 * With a guide, the brush is edge aware: it paints fully where the photo does not look like the bare wall
 * (the sofa, the lamp) and only lightly where it does, so a quick, rough stroke follows the object's outline.
 */

import { wallRim } from '@/lib/tile-designer/photoRim'

/** Expected bare-wall colour at a photo pixel, linear RGB 0..1, or null where there is no wall. */
export type WallColourAt = (x: number, y: number) => [number, number, number] | null

const LIN = new Float32Array(256)
for (let i = 0; i < 256; i++) {
  const v = i / 255
  LIN[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

/**
 * How much a photo pixel (linear RGB) looks like the bare wall here, 0 to 1. Colour and brightness are judged apart:
 * the wall's own hue, or richer (a falloff turns cream amber), is the wall's colour. Much darker (a chair) is an
 * object; a soft shadow is not. Brighter in the wall's own hue is a lamp's glow on the wall; brighter in another hue
 * (a white pillow on a yellow wall) or clipped (the shade itself) is an object.
 */
function wallLikeness(r0: number, g0: number, b0: number, clipped: boolean, wall: [number, number, number]): number {
  const L = 0.2126 * r0 + 0.7152 * g0 + 0.0722 * b0 + 1e-3
  const Lw = 0.2126 * wall[0] + 0.7152 * wall[1] + 0.0722 * wall[2] + 1e-3
  const lr = Math.log((L + 0.02) / (Lw + 0.02))
  const px3 = [r0, g0, b0], xc = [0, 0, 0], wc = [0, 0, 0]
  let ww = 0, xw = 0
  for (let ch = 0; ch < 3; ch++) {
    xc[ch] = Math.log(px3[ch] / L + 0.05); wc[ch] = Math.log(wall[ch] / Lw + 0.05)
    ww += wc[ch] * wc[ch]; xw += xc[ch] * wc[ch]
  }
  const t = ww > 0.004 ? Math.min(2.5, Math.max(0.85, xw / ww)) : 1
  let dc = 0
  for (let ch = 0; ch < 3; ch++) dc = Math.max(dc, Math.abs(xc[ch] - t * wc[ch]))
  // Near white, a camera washes colour out, so a bright patch may drift towards white and still be wall.
  dc /= 1 + 0.3 * Math.max(0, lr)
  const glowish = 1 - Math.min(1, Math.max(0, (dc - 0.05) / 0.15))
  // A clipped pixel tells nothing about its colour; it is taken as the lamp or window it usually is.
  if (clipped) return 0
  const dl = lr < 0 ? -lr * 0.28 : lr * (0.4 - 0.28 * glowish)
  return 1 - Math.min(1, Math.max(0, (Math.max(dc, dl) - 0.14) / 0.24))
}

export class PaintMask {
  readonly canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private guide: { img: ImageData; wallAt: WallColourAt } | null = null
  hasPaint = false
  /** The stroke being drawn: the mask before it, its path and the area it touched. */
  private open: { before: ImageData; hadPaint: boolean; path: [number, number][]; radius: number; erase: boolean; box: [number, number, number, number] } | null = null
  /** One entry per stroke or clear: the pixels it changed, so Undo takes back one stroke at a time. */
  private undoStack: { x: number; y: number; img: ImageData; hadPaint: boolean }[] = []

  constructor(width: number, height: number) {
    this.canvas = document.createElement('canvas')
    this.canvas.width = width
    this.canvas.height = height
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true })!
    this.fillBlack()
  }

  /** Photo pixels (same size as the mask) and the bare wall's colour model; null turns the guide off. */
  setGuide(img: ImageData | null, wallAt: WallColourAt | null) {
    this.guide = img && wallAt && img.width === this.canvas.width && img.height === this.canvas.height ? { img, wallAt } : null
  }

  private fillBlack() {
    this.ctx.globalCompositeOperation = 'source-over'
    this.ctx.fillStyle = '#000'
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height)
  }

  private stamp(x: number, y: number, radius: number, erase: boolean) {
    const c = this.ctx
    if (!this.guide || erase) {
      const rgb = erase ? '0,0,0' : '255,255,255'
      const g = c.createRadialGradient(x, y, 0, x, y, radius)
      g.addColorStop(0, `rgba(${rgb},0.9)`)
      g.addColorStop(0.55, `rgba(${rgb},0.55)`)
      g.addColorStop(1, `rgba(${rgb},0)`)
      c.globalCompositeOperation = 'source-over'
      c.fillStyle = g
      c.fillRect(x - radius, y - radius, radius * 2, radius * 2)
      return
    }
    const { img, wallAt } = this.guide
    const W = this.canvas.width, H = this.canvas.height
    const x0 = Math.max(0, Math.floor(x - radius)), y0 = Math.max(0, Math.floor(y - radius))
    const x1 = Math.min(W, Math.ceil(x + radius)), y1 = Math.min(H, Math.ceil(y + radius))
    if (x1 <= x0 || y1 <= y0) return
    const m = c.getImageData(x0, y0, x1 - x0, y1 - y0)
    const d = img.data
    // What the brush centre is on. When that is an object (not the wall), pixels of the same colour are that object
    // and are brought forward fully, even where they happen to look like the wall (a pale pillow on a pale wall).
    const cx = Math.min(W - 1, Math.max(0, Math.round(x))), cy = Math.min(H - 1, Math.max(0, Math.round(y)))
    const obj = [0, 0, 0]
    let cn = 0
    for (let b = Math.max(0, cy - 1); b <= Math.min(H - 1, cy + 1); b++)
      for (let a = Math.max(0, cx - 1); a <= Math.min(W - 1, cx + 1); a++) {
        const k = 4 * (b * W + a)
        obj[0] += LIN[d[k]]; obj[1] += LIN[d[k + 1]]; obj[2] += LIN[d[k + 2]]; cn++
      }
    for (let ch = 0; ch < 3; ch++) obj[ch] /= cn
    const kc = 4 * (cy * W + cx)
    const cWall = wallAt(cx + 0.5, cy + 0.5)
    const onObject = cWall ? wallLikeness(obj[0], obj[1], obj[2], Math.max(d[kc], d[kc + 1], d[kc + 2]) >= 250, cWall) < 0.5 : true
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const r = Math.hypot(px + 0.5 - x, py + 0.5 - y) / radius
        if (r >= 1) continue
        // Brush falloff: firm core, soft rim.
        const a = 1 - Math.max(0, (r - 0.6) / 0.4) ** 2
        // The middle of the brush always paints: an object close to the wall's colour (a blue sofa on a pale blue wall)
        // still comes forward where the visitor brushes over it. Only the rim follows edges.
        let core = Math.min(1, Math.max(0, (r - 0.3) / 0.3))
        const k = 4 * (py * W + px)
        const wall = wallAt(px + 0.5, py + 0.5)
        const r0 = LIN[d[k]], g0 = LIN[d[k + 1]], b0 = LIN[d[k + 2]]
        let wallLike = wall ? wallLikeness(r0, g0, b0, Math.max(d[k], d[k + 1], d[k + 2]) >= 250, wall) : 0
        if (onObject && wallLike > 0) {
          const dObj = Math.max(Math.abs(Math.log((r0 + 0.02) / (obj[0] + 0.02))), Math.abs(Math.log((g0 + 0.02) / (obj[1] + 0.02))), Math.abs(Math.log((b0 + 0.02) / (obj[2] + 0.02))))
          wallLike = Math.min(wallLike, Math.min(1, Math.max(0, (dObj - 0.12) / 0.2)))
          // Narrow the transition only across a clear object-to-wall step.
          // Keep the full core for a pale object close to the wall colour.
          if (dObj > 0.4 && wallLike > 0.8) core = Math.min(1, Math.max(0, (r - 0.3) / 0.1))
        }
        // The mask takes the strongest stamp, not the sum: going over a patch of wall again does not wear it through.
        const strength = a * (1 - wallLike * core)
        const j = 4 * ((py - y0) * (x1 - x0) + (px - x0))
        const v = Math.max(m.data[j], 255 * strength)
        m.data[j] = m.data[j + 1] = m.data[j + 2] = v
        m.data[j + 3] = 255
      }
    }
    c.putImageData(m, x0, y0)
  }

  /** Start a stroke (pointer down). The stroke's segments follow with stroke(), and endStroke() closes it. */
  beginStroke(radius: number, erase: boolean) {
    this.open = { before: this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height), hadPaint: this.hasPaint, path: [], radius, erase, box: [Infinity, Infinity, -Infinity, -Infinity] }
  }

  /**
   * Finish the stroke. A brush stroke that comes back to where it started, round an area, fills that area:
   * the quick way to bring a large piece of furniture forward is to draw round it.
   */
  cancelStroke() {
    if (!this.open) return
    this.ctx.putImageData(this.open.before, 0, 0)
    this.hasPaint = this.open.hadPaint
    this.open = null
  }

  endStroke(allowFill = true) {
    const o = this.open
    this.open = null
    if (!o || !o.path.length) return
    const p = o.path
    const [sx, sy] = p[0], [ex, ey] = p[p.length - 1]
    let len = 0, area = 0
    for (let i = 1; i < p.length; i++) len += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])
    for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; area += a[0] * b[1] - b[0] * a[1] }
    area = Math.abs(area) / 2
    let closed = false
    const near = Math.max(3 * o.radius, 0.04 * Math.min(this.canvas.width, this.canvas.height))
    if (allowFill && !o.erase && len > 8 * o.radius && Math.hypot(ex - sx, ey - sy) < near && area > 6 * o.radius * o.radius) {
      const c = this.ctx
      c.globalCompositeOperation = 'source-over'
      c.fillStyle = '#fff'
      c.beginPath()
      c.moveTo(sx, sy)
      for (const q of p) c.lineTo(q[0], q[1])
      c.closePath()
      c.fill()
      this.hasPaint = true
      closed = true
    }
    if (!o.erase) this.trimRim(o, closed)
    this.remember(o.before, o.box, o.hadPaint)
  }

  /** Take the bare wall out of the rim of the stroke just painted, up to the object's outline (photoRim.ts). */
  private trimRim(o: NonNullable<PaintMask['open']>, closed: boolean) {
    if (!this.guide) return
    const { img, wallAt } = this.guide
    const W = this.canvas.width, H = this.canvas.height
    const x0 = Math.max(0, Math.floor(o.box[0]) - 2), y0 = Math.max(0, Math.floor(o.box[1]) - 2)
    const w = Math.min(W, Math.ceil(o.box[2]) + 2) - x0, h = Math.min(H, Math.ceil(o.box[3]) + 2) - y0
    if (w < 3 || h < 3) return
    const now = this.ctx.getImageData(x0, y0, w, h)
    const data = new Uint8ClampedArray(4 * w * h), region = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) {
      const row = 4 * ((y + y0) * W + x0)
      data.set(img.data.subarray(row, row + 4 * w), 4 * y * w)
      for (let x = 0; x < w; x++) {
        const is = now.data[4 * (y * w + x)], was = o.before.data[row + 4 * x]
        region[y * w + x] = was > 127 ? 2 : is > was ? 1 : 0
      }
    }
    const isWall = (i: number) => {
      const wall = wallAt((i % w) + x0 + 0.5, Math.floor(i / w) + y0 + 0.5)
      if (!wall) return false
      const r = LIN[data[4 * i]], g = LIN[data[4 * i + 1]], b = LIN[data[4 * i + 2]]
      // Much brighter than the wall may be a lamp shade the loop cut across: no place to start.
      const up = (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.02) / (0.2126 * wall[0] + 0.7152 * wall[1] + 0.0722 * wall[2] + 0.02)
      return up < 1.45 && wallLikeness(r, g, b, false, wall) > 0.6
    }
    // An open stroke runs along the object, so the search stops at its line; a loop runs outside it.
    let stop: Uint8Array | null = null
    if (!closed) {
      stop = new Uint8Array(w * h)
      for (let k = 1; k < o.path.length; k++) {
        const [ax, ay] = o.path[k - 1], [bx, by] = o.path[k], m = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay)))
        for (let t = 0; t <= m; t++) {
          const x = Math.round(ax + ((bx - ax) * t) / m) - x0, y = Math.round(ay + ((by - ay) * t) / m) - y0
          if (x >= 0 && y >= 0 && x < w && y < h) stop[y * w + x] = 1
        }
      }
    }
    const cut = wallRim({ data, w, h, region, isWall, stop, reach: Math.round(closed ? o.radius + 0.06 * Math.min(W, H) : 2 * o.radius) })
    if (!cut) return
    for (let i = 0; i < w * h; i++) {
      if (!cut[i]) continue
      const was = o.before.data[4 * ((Math.floor(i / w) + y0) * W + x0 + (i % w))]
      now.data[4 * i] = now.data[4 * i + 1] = now.data[4 * i + 2] = was + ((now.data[4 * i] - was) * (255 - cut[i])) / 255
    }
    this.ctx.putImageData(now, x0, y0)
  }

  /** Keep what the area under a stroke was before it; the oldest strokes go first past about 48 MB. */
  private remember(before: ImageData, box: [number, number, number, number], hadPaint: boolean) {
    const W = this.canvas.width, H = this.canvas.height
    const x0 = Math.max(0, Math.floor(box[0])), y0 = Math.max(0, Math.floor(box[1]))
    const x1 = Math.min(W, Math.ceil(box[2])), y1 = Math.min(H, Math.ceil(box[3]))
    if (x1 <= x0 || y1 <= y0) return
    const img = new ImageData(x1 - x0, y1 - y0)
    for (let y = y0; y < y1; y++) img.data.set(before.data.subarray(4 * (y * W + x0), 4 * (y * W + x1)), 4 * (y - y0) * (x1 - x0))
    this.undoStack.push({ x: x0, y: y0, img, hadPaint })
    let bytes = this.undoStack.reduce((n, u) => n + u.img.data.length, 0)
    while (this.undoStack.length > 1 && bytes > 48e6) bytes -= this.undoStack.shift()!.img.data.length
  }
  get depth() { return this.undoStack.length }
  get canUndo() { return this.undoStack.length > 0 }

  /** Take back the last stroke, fill or clear. */
  undo() {
    const u = this.undoStack.pop()
    if (!u) return
    this.ctx.putImageData(u.img, u.x, u.y)
    this.hasPaint = u.hadPaint
  }

  /** Paint or erase a soft stroke from (x0, y0) to (x1, y1). */
  stroke(x0: number, y0: number, x1: number, y1: number, radius: number, erase: boolean) {
    const o = this.open
    if (o) {
      if (!o.path.length) o.path.push([x0, y0])
      o.path.push([x1, y1])
      o.box[0] = Math.min(o.box[0], x0 - radius, x1 - radius); o.box[1] = Math.min(o.box[1], y0 - radius, y1 - radius)
      o.box[2] = Math.max(o.box[2], x0 + radius, x1 + radius); o.box[3] = Math.max(o.box[3], y0 + radius, y1 + radius)
    }
    const dist = Math.hypot(x1 - x0, y1 - y0)
    const step = Math.max(1, radius * (this.guide && !erase ? 0.35 : 0.22))
    const n = Math.max(1, Math.ceil(dist / step))
    for (let i = 0; i <= n; i++) {
      const t = i / n
      this.stamp(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, radius, erase)
    }
    if (!erase) this.hasPaint = true
  }

  clear(force = false) {
    if (force || this.hasPaint) {
      this.remember(this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height), [0, 0, this.canvas.width, this.canvas.height], true)
    }
    this.fillBlack()
    this.hasPaint = false
  }
}
