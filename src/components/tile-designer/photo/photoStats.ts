/**
 * What the compositor needs to know about a plate's photo, measured once when it loads:
 * - the white point (how bright and what colour a white surface looks in this photo),
 * - a smooth map of the bare wall's light inside the quad, robust to furniture, frames and lamps in front of it,
 * - grain and softness, so the tiles can be matched to the camera.
 * Everything here runs in the browser on the decoded photo; nothing leaves the device.
 */
import { kelvinToRgb, type WallPlate } from '@/lib/tile-designer/plate'
import { applyH, unitToQuad, type Pt } from './homography'
import { estimateBlur, estimateGrain, boxBlur } from './lightEstimate'

export type PhotoStats = {
  /** Wall light map, wallN x wallN, RGBA float, linear, row 0 = top of the wall. */
  wallMap: Float32Array
  wallN: number
  /** Mean linear colour of the bare wall. */
  wallMean: [number, number, number]
  /** Linear colour a white surface would have on this wall, on average (the light, times exposure). */
  illum: [number, number, number]
  /** Linear luminance of the photo's white point. */
  white: number
  /** Mean of the plate's light layer inside the quad, in linear light (when it has one). */
  layerMean: number
  grain: number
  blurPx: number
}

const LIN = new Float32Array(256)
for (let i = 0; i < 256; i++) {
  const v = i / 255
  LIN[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}
/** Warm white plaster under neutral light, sRGB: the bare wall of a ready room unless its plate gives `wall.paint`. */
const PLASTER = [236, 230, 216]
const lum = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

function pixels(src: CanvasImageSource, w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, 0, 0, w, h)
  return ctx.getImageData(0, 0, w, h)
}

/** White point: bright, unclipped, fairly neutral pixels. */
export function whitePoint(d: Uint8ClampedArray | Uint8Array, keep?: (i: number) => boolean): { white: number; colour: [number, number, number] } | null {
  const n = d.length / 4
  const L: number[] = []
  for (let i = 0; i < n; i++) {
    if (keep && !keep(i)) continue
    const r = d[4 * i], g = d[4 * i + 1], b = d[4 * i + 2]
    if (Math.max(r, g, b) >= 250) continue
    L.push(lum(LIN[r], LIN[g], LIN[b]))
  }
  if (L.length < 100) return null
  const sorted = Float32Array.from(L).sort()
  const white = sorted[Math.floor(sorted.length * 0.985)]
  const lo = sorted[Math.floor(sorted.length * 0.94)]
  let sr = 0, sg = 0, sb = 0, cnt = 0
  for (let i = 0; i < n; i++) {
    if (keep && !keep(i)) continue
    const r = d[4 * i], g = d[4 * i + 1], b = d[4 * i + 2]
    const mx = Math.max(r, g, b)
    if (mx >= 250) continue
    const R = LIN[r], G = LIN[g], B = LIN[b]
    const y = lum(R, G, B)
    if (y < lo || y > white * 1.2) continue
    if ((mx - Math.min(r, g, b)) / Math.max(mx, 1) > 0.45) continue
    sr += R; sg += G; sb += B; cnt++
  }
  if (cnt < 20) return { white, colour: [1, 1, 1] }
  const y = lum(sr, sg, sb) || 1
  return { white, colour: [sr / y, sg / y, sb / y] }
}

/**
 * Smooth light map of the bare wall inside the quad (linear RGB), n x n, row 0 at the top.
 * Cells that stand out from their neighbours or the smooth trend (a sofa, a frame, a headboard), clipped (a lamp
 * shade) or masked as foreground (brushed forward) are filled in from the surrounding wall before smoothing, so the
 * map follows the light and not the objects.
 */
export function wallLightMap(img: ImageData, quad: Pt[], fg: ImageData | null, n = 40): { map: Float32Array; mean: [number, number, number] } | null {
  const H = unitToQuad(quad)
  if (!H) return null
  const w = img.width, h = img.height, d = img.data
  const R = new Float32Array(n * n), G = new Float32Array(n * n), B = new Float32Array(n * n), Y = new Float32Array(n * n)
  const ok = new Uint8Array(n * n), seen = new Uint8Array(n * n)
  const ss = 3
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let sr = 0, sg = 0, sb = 0, cnt = 0, clipped = 0, front = 0
    for (let a = 0; a < ss; a++) for (let b = 0; b < ss; b++) {
      const [x, y] = applyH(H, (i + (b + 0.5) / ss) / n, (j + (a + 0.5) / ss) / n)
      const px = Math.round(x - 0.5), py = Math.round(y - 0.5)
      if (px < 0 || py < 0 || px >= w || py >= h) continue
      const k = 4 * (py * w + px)
      if (Math.max(d[k], d[k + 1], d[k + 2]) >= 250) clipped++
      if (fg && fg.data[k] > 110) front++
      sr += LIN[d[k]]; sg += LIN[d[k + 1]]; sb += LIN[d[k + 2]]; cnt++
    }
    const idx = j * n + i
    if (!cnt) continue
    seen[idx] = 1
    R[idx] = sr / cnt; G[idx] = sg / cnt; B[idx] = sb / cnt
    Y[idx] = lum(R[idx], G[idx], B[idx])
    ok[idx] = clipped * 3 < cnt && front * 2 < cnt ? 1 : 0
  }
  // Robust quadratic trend of luminance over the wall, iteratively ignoring cells far below or above it. It is only a
  // backstop against large objects; the local test below does the real sorting.
  const basis = (u: number, v: number) => [1, u, v, u * u, u * v, v * v]
  let coef = [0, 0, 0, 0, 0, 0]
  const use = Uint8Array.from(ok)
  const median = (() => {
    const vals: number[] = []
    for (let i = 0; i < n * n; i++) if (ok[i]) vals.push(Y[i])
    vals.sort((a, b) => a - b)
    return vals.length ? vals[Math.floor(vals.length / 2)] : 0
  })()
  if (!median) return null
  coef[0] = median
  const fitAt = (i: number) => {
    const u = ((i % n) + 0.5) / n - 0.5
    const v = (Math.floor(i / n) + 0.5) / n - 0.5
    return Math.max(1e-4, basis(u, v).reduce((acc, x, k) => acc + x * coef[k], 0))
  }
  for (let it = 0; it < 4; it++) {
    for (let i = 0; i < n * n; i++) {
      if (!ok[i]) { use[i] = 0; continue }
      const f = it === 0 ? median : fitAt(i)
      use[i] = Y[i] > 0.5 * f && Y[i] < 2.4 * f ? 1 : 0
    }
    const A = Array.from({ length: 6 }, () => new Array(6).fill(0)), bv = new Array(6).fill(0)
    let m = 0
    for (let i = 0; i < n * n; i++) {
      if (!use[i]) continue
      const u = (i % n + 0.5) / n - 0.5, v = (Math.floor(i / n) + 0.5) / n - 0.5
      const bs = basis(u, v)
      for (let r = 0; r < 6; r++) { bv[r] += bs[r] * Y[i]; for (let c = 0; c < 6; c++) A[r][c] += bs[r] * bs[c] }
      m++
    }
    if (m < 12) break
    for (let r = 0; r < 6; r++) A[r][r] += 1e-6 * m
    const sol = solve6(A, bv)
    if (!sol) break
    coef = sol
  }
  // A cell is wall light when it sits near its neighbours (a 7 x 7 median): a frame or a socket stands out, while a
  // lamp's steep falloff into a dark corner changes smoothly and stays. Far from the trend at all, it is an object.
  // The wall's own hue, from the cells the trend trusts. A cell off that hue line (a white pillow on a yellow wall, a
  // red headboard) is an object even when it fills a whole stretch of the wall; richer or paler in the same hue is light.
  // Per-channel median, so a bed's worth of pillows across the lower wall does not pull the reference towards them.
  const med3 = [R, G, B].map((ch) => {
    const v: number[] = []
    for (let i = 0; i < n * n; i++) if (use[i] && Y[i] > 1e-5) v.push(ch[i] / Y[i])
    v.sort((a, b) => a - b)
    return v.length ? v[Math.floor(v.length / 2)] : 1
  })
  const wc = med3.map((v) => Math.log(v + 0.05))
  const ww = wc[0] * wc[0] + wc[1] * wc[1] + wc[2] * wc[2]
  const offHue = (i: number) => {
    const y = Math.max(Y[i], 1e-5)
    const xc = [Math.log(R[i] / y + 0.05), Math.log(G[i] / y + 0.05), Math.log(B[i] / y + 0.05)]
    const t = ww > 0.004 ? clamp((xc[0] * wc[0] + xc[1] * wc[1] + xc[2] * wc[2]) / ww, 0.75, 2.5) : 1
    return Math.max(Math.abs(xc[0] - t * wc[0]), Math.abs(xc[1] - t * wc[1]), Math.abs(xc[2] - t * wc[2]))
  }
  const keep = new Uint8Array(n * n)
  const nb: number[] = []
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const idx = j * n + i
    if (!ok[idx]) continue
    nb.length = 0
    for (let b = Math.max(0, j - 3); b <= Math.min(n - 1, j + 3); b++)
      for (let a = Math.max(0, i - 3); a <= Math.min(n - 1, i + 3); a++) if (ok[b * n + a]) nb.push(Y[b * n + a])
    nb.sort((x, y) => x - y)
    const med = nb[Math.floor(nb.length / 2)]
    const f = fitAt(idx)
    keep[idx] = Y[idx] > 0.55 * med && Y[idx] < 2.2 * med && Y[idx] > 0.15 * f && Y[idx] < 4 * f && offHue(idx) < 0.22 ? 1 : 0
  }
  // A large dark thing (a picture, a television, a stove) fills its own neighbourhood, so the test above keeps it, and
  // its darkness would print on the tiles as a ghost of itself. Shadow and falloff fade in over several cells; a thing
  // stops at a sharp edge. Each connected stretch well below the trend whose outline is a sharp step is taken out.
  {
    const below = new Uint8Array(n * n)
    for (let i = 0; i < n * n; i++) if (ok[i] && Y[i] < 0.78 * fitAt(i)) below[i] = 1
    const done = new Uint8Array(n * n)
    const queue: number[] = [], region: number[] = [], steps: number[] = []
    const inReg = new Uint8Array(n * n)
    for (let s = 0; s < n * n; s++) {
      if (!below[s] || done[s] || Y[s] >= 0.6 * fitAt(s)) continue
      queue.length = 0; region.length = 0
      queue.push(s); done[s] = 1
      while (queue.length) {
        const c = queue.pop()!
        region.push(c); inReg[c] = 1
        const ci = c % n, cj = (c - ci) / n
        for (const q of [ci > 0 ? c - 1 : -1, ci < n - 1 ? c + 1 : -1, cj > 0 ? c - n : -1, cj < n - 1 ? c + n : -1])
          if (q >= 0 && below[q] && !done[q]) { done[q] = 1; queue.push(q) }
      }
      steps.length = 0
      for (const c of region) {
        const ci = c % n, cj = (c - ci) / n
        for (const q of [ci > 0 ? c - 1 : -1, ci < n - 1 ? c + 1 : -1, cj > 0 ? c - n : -1, cj < n - 1 ? c + n : -1])
          if (q >= 0 && !inReg[q] && ok[q]) steps.push(Y[q] / Math.max(Y[c], 1e-5))
      }
      for (const c of region) inReg[c] = 0
      if (steps.length < 3) continue
      steps.sort((a, b) => a - b)
      if (steps[Math.floor(steps.length / 2)] > 1.35) for (const c of region) keep[c] = 0
    }
  }
  let kept = 0
  for (let i = 0; i < n * n; i++) kept += keep[i]
  if (kept < 12) return null
  // Everything else (objects, brushed areas, clipped highlights, the wall past the photo's edge) is filled in from the
  // surrounding wall, ring by ring.
  let known = Uint8Array.from(keep)
  for (let pass = 0; pass < 2 * n; pass++) {
    const next = Uint8Array.from(known)
    let todo = 0
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const idx = j * n + i
      if (known[idx]) continue
      let sr = 0, sg = 0, sb = 0, c = 0
      for (let b = Math.max(0, j - 1); b <= Math.min(n - 1, j + 1); b++)
        for (let a = Math.max(0, i - 1); a <= Math.min(n - 1, i + 1); a++) {
          const k = b * n + a
          if (!known[k]) continue
          sr += R[k]; sg += G[k]; sb += B[k]; c++
        }
      if (!c) { todo++; continue }
      R[idx] = sr / c; G[idx] = sg / c; B[idx] = sb / c
      next[idx] = 1
    }
    known = next
    if (!todo) break
  }
  const rad = Math.max(1, Math.round(n / 14))
  const Rb = boxBlur(R, n, rad, 2), Gb = boxBlur(G, n, rad, 2), Bb = boxBlur(B, n, rad, 2)
  const map = new Float32Array(n * n * 4)
  // The mean is taken over the part of the wall the photo shows: cells past the photo's edge are only a guess.
  let mr = 0, mg = 0, mb = 0, ms = 0
  for (let i = 0; i < n * n; i++) {
    map[4 * i] = Rb[i]; map[4 * i + 1] = Gb[i]; map[4 * i + 2] = Bb[i]; map[4 * i + 3] = 1
    if (seen[i]) { mr += Rb[i]; mg += Gb[i]; mb += Bb[i]; ms++ }
  }
  if (!ms) return null
  return { map, mean: [mr / ms, mg / ms, mb / ms] }
}

function solve6(A: number[][], b: number[]): number[] | null {
  const M = A.map((row, i) => [...row, b[i]])
  const n = 6
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-14) return null
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = M[r][c] / M[c][c]
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  return M.map((row, i) => row[n] / row[i])
}

/**
 * Sensor noise, not wall texture: the standard deviation of a small high-pass in many 6 x 6 patches inside the quad,
 * taken at the quiet end (20th percentile), in sRGB units. Null when the quad shows too little of the photo.
 */
export function noiseFloor(img: ImageData, H: number[]): number | null {
  const w = img.width, h = img.height, d = img.data
  const Lp = (x: number, y: number) => { const k = 4 * (y * w + x); return (0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2]) / 255 }
  const out: number[] = []
  const N = 28
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const [cx, cy] = applyH(H, (i + 0.5) / N, (j + 0.5) / N)
    const x0 = Math.round(cx) - 3, y0 = Math.round(cy) - 3
    if (x0 < 1 || y0 < 1 || x0 + 7 >= w || y0 + 7 >= h) continue
    let s = 0, s2 = 0
    for (let y = y0; y < y0 + 6; y++) for (let x = x0; x < x0 + 6; x++) {
      const hp = Lp(x, y) - 0.25 * (Lp(x - 1, y) + Lp(x + 1, y) + Lp(x, y - 1) + Lp(x, y + 1))
      s += hp; s2 += hp * hp
    }
    const m = s / 36
    out.push(Math.sqrt(Math.max(0, s2 / 36 - m * m)) / Math.sqrt(1.25))
  }
  if (out.length < 30) return null
  out.sort((a, b) => a - b)
  return clamp(out[Math.floor(out.length * 0.2)], 0.002, 0.03)
}

/**
 * The wall light map again, leaving out what the visitor brushed forward: run after painting so a lamp's glow or a
 * chair's darkness under the brush does not light the tiles. Same size and scale as measurePhoto's map.
 */
export function wallMapWithMask(plate: WallPlate, bg: CanvasImageSource, fg: CanvasImageSource): Float32Array | null {
  const iw = plate.image.width, ih = plate.image.height
  const s = Math.min(1, 480 / Math.max(iw, ih))
  const sw = Math.max(8, Math.round(iw * s)), sh = Math.max(8, Math.round(ih * s))
  const q = plate.wall.corners.map(([x, y]) => [x * s, y * s] as Pt)
  return wallLightMap(pixels(bg, sw, sh), q, pixels(fg, sw, sh))?.map ?? null
}

export function measurePhoto(plate: WallPlate, bg: CanvasImageSource, fg: CanvasImageSource | null, layer: CanvasImageSource | null): PhotoStats {
  const iw = plate.image.width, ih = plate.image.height
  // Small copy for colour and light, near full size for grain and softness.
  const s = Math.min(1, 480 / Math.max(iw, ih))
  const sw = Math.max(8, Math.round(iw * s)), sh = Math.max(8, Math.round(ih * s))
  const small = pixels(bg, sw, sh)
  const smallFg = fg ? pixels(fg, sw, sh) : null
  const q = plate.wall.corners.map(([x, y]) => [x * s, y * s] as Pt)
  // White point from the wall's neighbourhood (the quad's box, grown by a third), so a cool window across the room
  // does not set the colour of a lamp-lit wall. The whole photo is the fallback.
  const xs = q.map(p => p[0]), ys = q.map(p => p[1])
  const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys)
  const x0 = Math.min(...xs) - bw / 3, x1 = Math.max(...xs) + bw / 3, y0 = Math.min(...ys) - bh / 3, y1 = Math.max(...ys) + bh / 3
  const near = (i: number) => { const x = i % sw, y = Math.floor(i / sw); return x >= x0 && x <= x1 && y >= y0 && y <= y1 }
  const wp = whitePoint(small.data, near) ?? whitePoint(small.data)
  const wall = wallLightMap(small, q, smallFg)
  const n = 40
  const wallMap = wall?.map ?? new Float32Array(n * n * 4).fill(0.4)
  const wallMean = wall?.mean ?? [0.4, 0.4, 0.4]
  const wallL = Math.max(1e-4, lum(...wallMean))
  const white = Math.max(wp?.white ?? wallL, wallL)
  // The wall's own lightness against the photo's white: a pale wall near the white point, a dark one well below.
  // A pale, nearly neutral wall is most likely white paint, whatever else in the photo is brighter.
  const est = clamp((0.85 * wallL) / white, 0.18, 0.85)
  const mx = Math.max(...wallMean), mn = Math.min(...wallMean)
  const neutral = 1 - clamp((mx - mn) / Math.max(mx, 1e-4) / 0.3, 0, 1)
  const pale = clamp((wallL / white - 0.4) / 0.4, 0, 1)
  // Never far darker than a mid paint: when unsure, the tiles sit close to the wall they replace.
  const albedo = Math.max(est + (Math.max(est, 0.78) - est) * neutral * pale, 0.5 + 0.25 * neutral)
  const level = wallL / albedo
  // Light colour: the white point near the wall, the wall's own cast and the plate's colour temperature, blended.
  const k = kelvinToRgb(plate.light.colourK).map((v) => LIN[Math.round(v * 255)]) as [number, number, number]
  const kl = lum(...k) || 1
  const wc = wp?.colour ?? [1, 1, 1]
  const wm = wallMean.map((v) => v / wallL)
  // A softly tinted wall (cream under a lamp, white in shade) is mostly showing the light's colour, so it leads; a
  // strongly coloured wall (teal, terracotta) is mostly its paint, so the white point leads.
  const sat = (mx - mn) / Math.max(mx, 1e-4)
  const ew = 0.45 + 0.4 * (1 - clamp((sat - 0.35) / 0.4, 0, 1))
  let illum = [0, 1, 2].map((c) => Math.pow(Math.max(1e-4, wc[c]), 0.9 - ew) * Math.pow(Math.max(1e-4, wm[c]), ew) * Math.pow(Math.max(1e-4, k[c] / kl), 0.1)) as [number, number, number]
  if (plate.kind === 'room') {
    // A ready room's wall is bare plaster of a known colour, so its colour in the photo is the light's colour: a pale
    // tile on it takes the wall's warmth. Reading a lamp-lit plaster as orange paint left the tiles grey-green.
    const pc = (plate.wall.paint ?? PLASTER).map((v) => LIN[Math.round(clamp(v, 0, 255))])
    const pl = lum(pc[0], pc[1], pc[2]) || 1
    illum = [0, 1, 2].map((c) => Math.pow(Math.max(1e-4, wc[c]), 0.05) * Math.pow(Math.max(1e-4, wm[c] / (pc[c] / pl)), 0.85) * Math.pow(Math.max(1e-4, k[c] / kl), 0.1)) as [number, number, number]
  }
  const il = lum(...illum) || 1
  illum = illum.map((v) => (v / il) * level) as [number, number, number]

  let layerMean = 0.25
  if (layer) {
    const L = pixels(layer, sw, sh)
    const H = unitToQuad(q)
    let sum = 0, cnt = 0
    if (H) for (let j = 0; j < 24; j++) for (let i = 0; i < 24; i++) {
      const [x, y] = applyH(H, (i + 0.5) / 24, (j + 0.5) / 24)
      const px = Math.round(x - 0.5), py = Math.round(y - 0.5)
      if (px < 0 || py < 0 || px >= sw || py >= sh) continue
      sum += Math.pow(L.data[4 * (py * sw + px)] / 255, 2.2); cnt++
    }
    if (cnt) layerMean = Math.max(0.005, sum / cnt)
  }

  let grain = 0.01, blurPx = 0.6
  try {
    const fs = Math.min(1, 1600 / Math.max(iw, ih))
    const fw = Math.round(iw * fs), fh = Math.round(ih * fs)
    const full = pixels(bg, fw, fh)
    const Hf = unitToQuad(plate.wall.corners.map(([x, y]) => [x * fs, y * fs] as Pt))
    if (Hf) grain = noiseFloor(full, Hf) ?? clamp(estimateGrain(full, Hf), 0.003, 0.03)
    blurPx = estimateBlur(full) / fs
  } catch {
    // Keep the defaults.
  }
  return { wallMap, wallN: n, wallMean, illum, white, layerMean, grain, blurPx }
}
