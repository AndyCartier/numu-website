/**
 * A server-side picture of one tile, seen straight on, for link previews (no WebGL). The relief comes from the same
 * heightfield the 3D views use; it is shaded under the close-up's key light (from the upper left, 30 degrees above
 * the face), with cast shadows, a soft rounded arris, and a soft shadow on the plate under it. The finish is
 * mottled as on the 3D tile: this is a drawing of the shape, labelled as a visualisation study wherever it is shown.
 * Pure TypeScript plus node:zlib, so it runs in a route handler. Never import it from client code.
 */
import { deflateSync } from 'node:zlib'
import { buildHeightfield } from './heightfield'
import { outlineSignedDistance, tileBounds } from './outline'
import type { FinishId, Heightfield, ShapeSpec, SizeSpec } from './types'

/** Flat tones, as the Finish step's dots show them before their rendered crops arrive (controls.tsx). */
export const RELIEF_TONE: Record<FinishId, [number, number, number]> = {
  ivory: [0xd4, 0xcd, 0xbd],
  rust: [0x92, 0x68, 0x4a],
  dark: [0x9a, 0x8b, 0x75],
}

const KEY_AZIMUTH_DEG = 155
const KEY_ELEVATION_DEG = 30
/** Tangent of the light's half spread: about 8 degrees, a large softbox close to the table. */
const PENUMBRA = 0.14

type Rgb = [number, number, number]

function sampler(hf: Heightfield) {
  const { nx, ny, cellMm, data } = hf
  const x0 = (-(nx - 1) * cellMm) / 2, y0 = (-(ny - 1) * cellMm) / 2
  return (x: number, y: number) => {
    const fx = Math.min(nx - 1.001, Math.max(0, (x - x0) / cellMm))
    const fy = Math.min(ny - 1.001, Math.max(0, (y - y0) / cellMm))
    const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j
    const a = data[j * nx + i], b = data[j * nx + i + 1], c = data[(j + 1) * nx + i], d = data[(j + 1) * nx + i + 1]
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
  }
}

/** Light reaching each grid node, 0 in shadow to 1 lit, marched across the heightfield towards the key. */
function shadowGrid(hf: Heightfield, h: (x: number, y: number) => number, lx: number, ly: number, tanEl: number) {
  const { nx, ny, cellMm } = hf
  const x0 = (-(nx - 1) * cellMm) / 2, y0 = (-(ny - 1) * cellMm) / 2
  const out = new Float32Array(nx * ny)
  const step = cellMm * 0.4
  // The deepest relief is 25 mm, so no shadow is longer than 25 / tan(elevation).
  const reach = 26 / tanEl
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * cellMm, y = y0 + j * cellMm
    const base = hf.data[j * nx + i] + 0.15
    let lit = 1
    for (let t = step; t < reach; t += step) {
      // A broad softbox, not a point: the penumbra widens with the distance to what casts the shadow.
      const clear = (base + t * tanEl - h(x + lx * t, y + ly * t)) / (t * PENUMBRA)
      if (clear < 1) { lit = Math.min(lit, clear <= -1 ? 0 : (clear + 1) / 2); if (lit === 0) break }
    }
    out[j * nx + i] = lit
  }
  // Two light blurs: the march's steps never show as stripes along a shadow's edge.
  return blur121(blur121(out, nx, ny), nx, ny)
}

/** Smooth noise, 0..1, from a hashed lattice: the same design always gives the same picture. */
function noise(x: number, y: number, seed: number) {
  const at = (i: number, j: number) => {
    let n = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 1274126177)
    n = Math.imul(n ^ (n >>> 13), 1103515245)
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295
  }
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j
  const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v)
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b
}
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/** The finish at a point in mm, `up` its height from the valley (0) to the crest (1): mottled as on the 3D tile. */
function finishTone(finish: FinishId, x: number, y: number, up: number): Rgb {
  const grain = 0.94 + 0.12 * noise(x / 1.1, y / 1.1, 3)
  let c = RELIEF_TONE[finish]
  // Turned octaves, so the lattice never shows as squares.
  const broad = 0.45 * noise((x * 0.8 + y * 0.6) / 52, (y * 0.8 - x * 0.6) / 52, 5) + 0.33 * noise((x * 0.5 - y * 0.87) / 23, (y * 0.5 + x * 0.87) / 23, 7) + 0.22 * noise((x * 0.95 + y * 0.31) / 8, (y * 0.95 - x * 0.31) / 8, 31)
  // Fine flakes at two sizes, gathered into soft patches: never a hard-edged blotch.
  const flake = 0.55 * noise(x / 1.5, y / 1.1, 11) + 0.45 * noise(x / 0.7, y / 0.9, 19)
  if (finish === 'rust') {
    c = mix([0x74, 0x47, 0x32], [0xb2, 0x7c, 0x3e], smooth(0.3, 0.72, broad))
    const patch = 0.55 * noise(x / 34, y / 34, 13) + 0.25 * noise(x / 11, y / 11, 23) + 0.2 * up
    c = mix(c, [0xcf, 0xc5, 0xb5], 0.8 * smooth(0.0, 0.16, flake - 0.98 + 0.78 * patch))
  } else if (finish === 'dark') {
    c = mix([0xcf, 0xc4, 0xae], [0xb4, 0xa4, 0x89], smooth(0.35, 0.7, broad))
    const patch = 0.65 * noise(x / 40, y / 40, 17) + 0.2 * noise(x / 11, y / 11, 29) + 0.15 * (1 - up)
    c = mix(c, [0x45, 0x34, 0x28], 0.85 * smooth(0.0, 0.18, flake - 1.08 + 0.92 * patch))
  }
  return [c[0] * grain, c[1] * grain, c[2] * grain]
}

/** One 1-2-1 blur across and up a grid. */
function blur121(src: Float32Array, nx: number, ny: number) {
  const tmp = new Float32Array(nx * ny), out = new Float32Array(nx * ny)
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    tmp[j * nx + i] = (src[j * nx + Math.max(0, i - 1)] + src[j * nx + i] * 2 + src[j * nx + Math.min(nx - 1, i + 1)]) / 4
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    out[j * nx + i] = (tmp[Math.max(0, j - 1) * nx + i] + tmp[j * nx + i] * 2 + tmp[Math.min(ny - 1, j + 1) * nx + i]) / 4
  }
  return out
}

/**
 * RGB pixels of the tile on a ground colour, `px` on the tile's long side, plus the canvas margin `pad` all round
 * (the soft shadow lands in it). Rendered at 2x and averaged down, so edges are smooth.
 */
export function renderRelief(shape: ShapeSpec, size: SizeSpec, finish: FinishId, opts: { px: number; pad: number; ground: Rgb }) {
  const b = tileBounds(size)
  const long = Math.max(b.widthMm, b.heightMm)
  // The grid the 3D tile is built from (2.5 mm): finer grids show the morphology passes' small facets as streaks.
  const hf = buildHeightfield(shape, size)
  const h = sampler(hf)
  // Normals read a lightly smoothed copy, as the 3D mesh's smooth normals do.
  const hn = sampler({ ...hf, data: blur121(hf.data, hf.nx, hf.ny) })
  const sd = outlineSignedDistance(size)
  const az = (KEY_AZIMUTH_DEG * Math.PI) / 180, el = (KEY_ELEVATION_DEG * Math.PI) / 180
  const L = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)]
  const lxy = Math.hypot(L[0], L[1])
  const shadow = shadowGrid(hf, h, L[0] / lxy, L[1] / lxy, Math.tan(el))
  const sh = sampler({ ...hf, data: shadow })

  const S = 2
  const tw = Math.round((opts.px * b.widthMm) / long), th = Math.round((opts.px * b.heightMm) / long)
  const W = tw + opts.pad * 2, H = th + opts.pad * 2
  const mmPerPx = long / opts.px / S
  let top = 0.1
  for (const v of hf.data) if (v > top) top = v
  const ground = opts.ground
  // The plate's shadow: the tile's outline pushed away from the light and softened.
  const offX = -L[0] / lxy * 7, offY = -L[1] / lxy * 7
  const out = new Uint8Array(W * H * 3)
  const acc = new Float32Array(3)
  // Slopes are read across about a grid cell: closer than that, the bilinear facets would show as streaks.
  const e = Math.max(mmPerPx, hf.cellMm * 0.8)
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    acc.fill(0)
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      // Pixel centre in mm from the tile's centre, y up.
      const x = ((px - opts.pad) * S + sx + 0.5) * mmPerPx - b.widthMm / 2
      const y = b.heightMm / 2 - ((py - opts.pad) * S + sy + 0.5) * mmPerPx
      const d = sd(x, y)
      // Ground, darkened under the tile's soft shadow.
      const ds = sd(x - offX, y - offY)
      const cast = 1 - 0.28 * (1 - smooth(-6, 14, ds))
      let r = ground[0] * cast, g = ground[1] * cast, bl = ground[2] * cast
      if (d < mmPerPx) {
        const hx = (hn(x + e, y) - hn(x - e, y)) / (2 * e), hy = (hn(x, y + e) - hn(x, y - e)) / (2 * e)
        let nx = -hx, ny = -hy, nz = 1
        // The arris: within 5 mm of the edge the face rounds over, outwards.
        if (d > -5) {
          const gx = (sd(x + 0.5, y) - sd(x - 0.5, y)), gy = (sd(x, y + 0.5) - sd(x, y - 0.5))
          const gl = Math.hypot(gx, gy) || 1
          const k = Math.tan(((d + 5) / 5) * 1.05)
          nx += (gx / gl) * k; ny += (gy / gl) * k
        }
        const nl = Math.hypot(nx, ny, nz)
        const ndl = Math.max(0, (nx * L[0] + ny * L[1] + nz * L[2]) / nl)
        const lit = sh(x, y)
        // Flat face: 0.56 + 0.76 * sin(30) = 0.94 of the tone. Slopes towards the light rise above it; shadow keeps a fill.
        const shade = 0.56 + 0.76 * ndl * (0.3 + 0.7 * lit)
        const cover = 1 - smooth(-mmPerPx, mmPerPx, d)
        const tone = finishTone(finish, x, y, h(x, y) / top)
        const tr = soft(tone[0] * shade), tg = soft(tone[1] * shade), tb = soft(tone[2] * shade)
        r = r * (1 - cover) + tr * cover; g = g * (1 - cover) + tg * cover; bl = bl * (1 - cover) + tb * cover
      }
      acc[0] += r; acc[1] += g; acc[2] += bl
    }
    const o = (py * W + px) * 3
    out[o] = Math.round(acc[0] / (S * S)); out[o + 1] = Math.round(acc[1] / (S * S)); out[o + 2] = Math.round(acc[2] / (S * S))
  }
  return { width: W, height: H, rgb: out }
}

function smooth(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
/** Rolls highlights off below 255 instead of clipping them flat. */
function soft(v: number) {
  return v < 215 ? v : 255 - 40 * Math.exp(-(v - 215) / 40)
}

const CRC = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 }
  return t
})()
function crc32(buf: Uint8Array) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

/** An 8-bit PNG: RGB, or RGBA with four channels. */
export function encodePng(width: number, height: number, rgb: Uint8Array, channels: 3 | 4 = 3): Uint8Array {
  const raw = new Uint8Array((width * channels + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * channels + 1)] = 0
    raw.set(rgb.subarray(y * width * channels, (y + 1) * width * channels), y * (width * channels + 1) + 1)
  }
  const ihdr = new Uint8Array(13)
  const dv = new DataView(ihdr.buffer)
  dv.setUint32(0, width); dv.setUint32(4, height)
  ihdr[8] = 8; ihdr[9] = channels === 4 ? 6 : 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', new Uint8Array())]
  const total = parts.reduce((s, p) => s + p.length, 0)
  const png = new Uint8Array(total)
  let o = 0
  for (const p of parts) { png.set(p, o); o += p.length }
  return png
}
