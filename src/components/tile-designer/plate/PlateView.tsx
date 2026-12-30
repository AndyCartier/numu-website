'use client'

/**
 * The compositing engine for wall plates (ready rooms and the visitor's photo).
 * Bottom to top: background photo, live 3D tiles (camera solved from the corners), the photo again under the foreground
 * mask, the tag. The tiles are rendered under neutral white light and then relit with the photo's own light: the
 * colour and brightness a white surface would have on that wall, read from the photo itself (white point, wall colour
 * and its local gradient, or the plate's light layer). That keeps exposure, white balance and the light falloff
 * consistent with the photo without a tone curve that shifts colours. Grain and softness are matched to the photo.
 * Only the selected plate's images are loaded. Visitor plates use blob URLs and never leave the browser.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import * as T from 'three'
import type { FinishId, WallLayout } from '@/lib/tile-designer/types'
import { VISUALISATION_TAG } from '@/lib/tile-designer/types'
import type { WallPlate } from '@/lib/tile-designer/plate'
import type { SendReveal } from '../moments/useSendReveal'
import { addLights, bindFinish, buildField, getTileMaterial, releaseRenderer, trackRenderer, wallClip } from '../tileField'
import { adjustWarmth } from '@/lib/tile-designer/photoLight'
import { markFonts, stampCanvas } from '../stamp'
import { applyH, homography, solveCamera } from './solve'
import { measurePhoto, wallMapWithMask, type PhotoStats } from '../photo/photoStats'

export type PlateViewHandle = {
  snapshot(): Promise<string | null>
  /**
   * The plate drawn now at up to `long` px on its long side (never past the photo's own size), without the wall label,
   * and the middle of the wall in it (px). For pictures cropped to other shapes, which carry their own mark.
   */
  still(long: number): Promise<{ canvas: HTMLCanvasElement; focus: [number, number] } | null>
  /** The wall point under a screen point, in mm from the wall's bottom-left corner, or null off the wall or before a draw. */
  wallPointAt(clientX: number, clientY: number): [number, number] | null
}
/** What the last on-screen draw used, so a screen point can be traced back onto the wall. */
type Hit = { cam: T.Camera; res: number[] | null; iw: number; ih: number; cw: number; ch: number; fullW: number; fullH: number; offX: number; offY: number; W: number; H: number }
type Props = {
  reveal?: SendReveal
  plate: WallPlate | null
  /** Visitor paint-back mask (white = in front of the tiles). Overrides plate.foreground. Bump maskVersion after painting. */
  foregroundCanvas?: HTMLCanvasElement | null
  maskVersion?: number
  /** Light override (the sun handle). */
  light?: WallPlate['light']
  warmth?: number
  softOverhead?: boolean
  geometry: T.BufferGeometry | null
  layout: WallLayout | null
  finishes: Record<string, FinishId>
  stages?: Record<string, number>
  seed: number
  /** How far the resting view is zoomed in (1 or more): the plate is drawn finer to match. */
  detail?: number
  /** Wall label for the snapshot (name, values, study code); without it the snapshot carries the tag alone. */
  stamp?: { name: string; values: string; code: string }
  /** The current plate's render: loading, ready (drawn from this plate's own images) or failed. */
  onStatus?: (s: 'loading' | 'ready' | 'failed') => void
  className?: string
}

type Loaded = {
  key: string
  bg: T.Texture
  fg: T.Texture | null
  /** The foreground mask as decoded, read on the CPU when a tap needs to know if something stands in front. */
  fgImg: CanvasImageSource & { width: number; height: number } | null
  layer: T.Texture | null
  sun: T.Texture | null
  tint: T.Texture | null
  /** Contact occlusion (v1.1) and its open-wall level, read inside the corners. */
  occ: T.Texture | null
  occOpen: number
  wall: T.DataTexture
  /** A visitor photo's pattern map and tile size in map cells, to take surface pattern out of the light map. */
  broad: { pattern: Float32Array; tileCells: [number, number] } | null
  stats: PhotoStats
  img: { w: number; h: number }
}

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }'
const FRAG = `
uniform sampler2D tBg, tTiles, tFg, tLayer, tWall, tKey, tSun, tTint, tOcc;
uniform float visitor, hasFg, hasLayer, layerMean, grain, uContact, uMargin, uShadeR, hasSun, hasTint, hasOcc, occOpen;
// With a sun map the tiles come in two renders: tTiles holds the soft fill only and tKey the key light only.
uniform vec3 uEfKey, uEfFill;
// layerMean is the mean of the light layer inside the quad, in linear light.
uniform vec3 uEf, uIllum, uWallMean;
uniform vec2 uOff, uScale, uImg, uBlur;
uniform mat3 uRes, uWallH;
uniform vec2 uQuad[4];
uniform float uQuadSign;
varying vec2 vUv;
// Signed distance, in photo pixels, inside the wall quad.
float insideQuad(vec2 p) {
  float d = 1e9;
  for (int i = 0; i < 4; i++) {
    vec2 a = uQuad[i], b = uQuad[(i + 1) % 4];
    vec2 e = b - a;
    d = min(d, uQuadSign * (e.x * (p.y - a.y) - e.y * (p.x - a.x)) / max(length(e), 1e-6));
  }
  return d;
}
float lum(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 toSrgb(vec3 c) { c = max(c, 0.); return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); }
vec4 tilesAt(sampler2D t, vec2 uv) {
  // Soften to the photo's own sharpness: centre plus a ring of six.
  vec4 s = texture2D(t, uv) * .4;
  for (int i = 0; i < 6; i++) {
    float a = float(i) * 1.0472;
    s += texture2D(t, uv + vec2(cos(a), sin(a)) * uBlur) * .1;
  }
  return s;
}
void main() {
  // Photo pixel (x right, y down) of this fragment, and the photo's texture coordinate.
  vec2 pp = vec2((uOff.x + vUv.x * uScale.x) * uImg.x, (uOff.y + (1. - vUv.y) * uScale.y) * uImg.y);
  vec2 bgUv = vec2(pp.x / uImg.x, 1. - pp.y / uImg.y);
  vec3 bg = texture2D(tBg, bgUv).rgb;
  // Where this photo pixel falls in the tile render: the solved camera fits the corners closely, the residual
  // homography makes the fit exact.
  vec3 r = uRes * vec3(pp, 1.);
  vec2 rp = r.xy / r.z;
  vec2 tuv = vec2((rp.x / uImg.x - uOff.x) / uScale.x, 1. - (rp.y / uImg.y - uOff.y) / uScale.y);
  vec4 tiles = tilesAt(tTiles, tuv);
  float d = insideQuad(pp);
  // Tile relief may stand a little proud of the outline; beyond that, nothing.
  float edge = smoothstep(-uMargin - 1., -uMargin + .5, d);
  tiles *= edge;
  // The tiles' own colour times their relief shading, against a flat white patch under the same light.
  vec3 shade = tiles.rgb / uEf;
  // Contact occlusion: at a junction (ceiling, floor, a side wall, a sofa close to the wall) less of the room's soft
  // light reaches the tiles. The fill takes it in full, the key only half, so a sun streak keeps its strength.
  float oc = hasOcc > .5 ? clamp(texture2D(tOcc, bgUv).r / occOpen, 0., 1.) : 1.;
  if (hasSun > .5) {
    // The key light reaches only where the sun map says: there the relief rakes and casts shadows, elsewhere it takes
    // the soft fill alone, as the plaster does in the photo.
    vec4 k = tilesAt(tKey, tuv) * edge;
    float sn = texture2D(tSun, bgUv).r;
    shade = hasOcc > .5 ? (tiles.rgb * oc + sn * k.rgb * mix(1., oc, .5)) / (uEfFill + sn * uEfKey)
                        : (tiles.rgb + sn * k.rgb) / (uEfFill + sn * uEfKey);
    tiles.a = tiles.a + (1. - tiles.a) * sn * k.a;
  } else if (hasOcc > .5) {
    shade *= mix(1., oc, .75);
  }

  // The light on the wall here: colour and level a white surface would have.
  vec3 w = uWallH * vec3(pp, 1.);
  vec2 wuv = clamp(w.xy / w.z, 0., 1.);
  // The map's first row is the top of the wall, and a DataTexture's first row sits at t = 0: no flip.
  // Alpha: how plain the wall is here (1 = plain; a tapestry or wallpaper has its pattern taken out of the map).
  vec4 wl4 = texture2D(tWall, wuv);
  vec3 wl = wl4.rgb;
  float wlL = max(lum(wl), 1e-4);
  float ratio = hasLayer > .5 ? clamp(pow(texture2D(tLayer, bgUv).r, 2.2) / max(layerMean, .005), .2, 3.)
                              : clamp(wlL / max(lum(uWallMean), 1e-4), .03, 8.);
  vec3 chroma = clamp((wl / wlL) / (uWallMean / max(lum(uWallMean), 1e-4)), vec3(.45), vec3(1.8));
  float fg = hasFg > .5 ? texture2D(tFg, bgUv).r : 0.;
  // Finer light than the map holds, read off the bare wall around this pixel: the shadow under a shelf, the glow
  // above a lamp. Only where the photo has the wall's own colour (a shadow, not a dark picture frame), and only for
  // a visitor's photo (a room's light layer already carries it), and only on plain wall: on a pattern it is the pattern.
  float fine = 1.;
  float contact = 0.;
  if (hasLayer < .5 && uShadeR > 0.) {
    vec2 st = uShadeR / uImg;
    // Brushed-forward pixels (a lamp, a chair) are left out, so their glow or darkness stays off the tiles.
    float w0 = 2. * (1. - fg) * smoothstep(.4, .65, lum(bg) / wlL);
    vec3 lb = bg * w0;
    float wsum = w0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * .7854 + .39;
      vec2 o = vec2(cos(a), sin(a));
      vec2 u1 = bgUv + o * st, u2 = bgUv + o * st * .5;
      float k1 = hasFg > .5 ? 1. - texture2D(tFg, u1).r : 1.;
      float k2 = hasFg > .5 ? 1. - texture2D(tFg, u2).r : 1.;
      // Shadow only on the tile side of a brushed edge. The inner ring
      // contributes more so the shadow fades away from the contact.
      contact += (1. - mix(k1, k2, .65)) / 8.;
      vec3 c1 = texture2D(tBg, u1).rgb, c2 = texture2D(tBg, u2).rgb;
      // Far darker than the wall is a thing (a picture, a stove, a lamp base), not its shadow: left out, so an object
      // the visitor has not brushed forward does not print a ghost of itself on the tiles.
      k1 *= smoothstep(.4, .65, lum(c1) / wlL);
      k2 *= smoothstep(.4, .65, lum(c2) / wlL);
      lb += c1 * k1 + c2 * k2;
      wsum += k1 + k2;
    }
    if (wsum > .5) {
      lb /= wsum;
      float lbL = max(lum(lb), 1e-4);
      // Same hue as the wall, allowing it to be richer or paler: a lamp's falloff turns a cream wall amber, not a
      // different colour. Anything off that line is an object, not light.
      vec3 xc = log(lb / lbL + .03), wc = log(wl / wlL + .03);
      float ww = dot(wc, wc);
      float t = ww > .004 ? clamp(dot(xc, wc) / ww, .7, 2.5) : 1.;
      vec3 dc = abs(xc - t * wc);
      float same = 1. - smoothstep(.1, .28, max(dc.r, max(dc.g, dc.b)));
      // Retain a narrow band of sunlight where both the centre and the
      // neighbouring wall are bright. Keep the dark-object rejection above.
      float streak = visitor * smoothstep(1.25, 1.8, lbL / wlL) * smoothstep(1.3, 2., lum(bg) / wlL);
      float gain = mix(lbL, lum(bg), .65 * streak) / wlL;
      fine = mix(1., clamp(gain, .5, 2. + streak), same * (1. - fg) * wl4.a);
    }
  }
  vec3 lc = uIllum * chroma;
  if (hasTint > .5) {
    // The plate's own map of the light's colour: only its hue counts, the level stays the measured one.
    vec3 tc = texture2D(tTint, bgUv).rgb;
    float tl = lum(tc);
    if (tl > .002) lc = lum(uIllum) * clamp(tc / tl, vec3(.2), vec3(4.));
  }
  vec3 E = lc * ratio * fine * (1. - .32 * visitor * contact * (1. - fg));

  vec3 wall = bg;
  // Read contact from nearby tile coverage. Leave the uncovered wall alone.
  if (tiles.a < .999 && uContact > 0.) {
    vec2 stepUv = .35 * uContact / (uImg * uScale);
    float cover = 0.;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * .785398;
      vec2 offset = stepUv * vec2(cos(a), sin(a));
      cover += texture2D(tTiles, tuv + offset).a;
    }
    wall *= 1. - .24 * cover / 8. * edge;
    if (visitor > .5) {
      float outer = 0.;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * .785398 + .392699;
        outer += texture2D(tTiles, tuv + 2.5 * stepUv * vec2(cos(a), sin(a))).a;
      }
      wall *= 1. - .12 * outer / 8. * edge;
    }
  }
  vec3 c = shade * E + wall * (1. - tiles.a);
  if (tiles.a <= 0.) {
    gl_FragColor = vec4(toSrgb(mix(wall, bg, fg)), 1.);
    return;
  }
  // Gentle shoulder on luminance only, so colours keep their hue.
  float L = lum(c);
  if (L > .82) c *= (.82 + .18 * (1. - exp(-(L - .82) / .18))) / L;
  vec3 s = toSrgb(c);
  // Luminance grain at the photo's own pixel size.
  s += (hash(floor(pp) + .5) + hash(floor(pp) + 17.3) - 1.) * grain * 2.45 * tiles.a;
  gl_FragColor = vec4(mix(s, toSrgb(bg), fg), 1.);
}`

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/**
 * How much of each wall-map cell is surface pattern (a tapestry, wallpaper, a lattice) and not plain wall, 0 to 1:
 * the median log-luminance gradient over the cell, read at about 1200 px across the photo. Plain plaster keeps a low
 * median under a lamp's falloff or a cast shadow (an edge crosses few of the cell's pixels); a pattern raises it
 * everywhere. Null when the photo cannot be read.
 */
function patternMap(src: CanvasImageSource, sw: number, sh: number, plate: WallPlate, n: number): Float32Array | null {
  const H = homography([[0, 0], [1, 0], [1, 1], [0, 1]], plate.wall.corners)
  if (!H || !sw || !sh) return null
  const k = Math.min(1, 1200 / Math.max(sw, sh))
  const cw = Math.max(8, Math.round(sw * k)), ch = Math.max(8, Math.round(sh * k))
  const cv = document.createElement('canvas')
  cv.width = cw; cv.height = ch
  const ctx = cv.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(src, 0, 0, cw, ch)
  let d: Uint8ClampedArray
  try { d = ctx.getImageData(0, 0, cw, ch).data } catch { return null }
  const lin = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  const LUT = new Float32Array(256).map((_, i) => lin(i))
  const l = new Float32Array(cw * ch)
  for (let i = 0; i < cw * ch; i++) l[i] = Math.log(0.2126 * LUT[d[4 * i]] + 0.7152 * LUT[d[4 * i + 1]] + 0.0722 * LUT[d[4 * i + 2]] + 0.01)
  const sx = cw / plate.image.width, sy = ch / plate.image.height
  const ss = 8, g: number[] = []
  const out = new Float32Array(n * n)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    g.length = 0
    for (let a = 0; a < ss; a++) for (let b = 0; b < ss; b++) {
      const [x, y] = applyH(H, (i + (b + 0.5) / ss) / n, (j + (a + 0.5) / ss) / n)
      const px = Math.round(x * sx - 0.5), py = Math.round(y * sy - 0.5)
      if (px < 1 || py < 1 || px >= cw - 1 || py >= ch - 1) continue
      const q = py * cw + px
      g.push(Math.hypot(l[q + 1] - l[q - 1], l[q + cw] - l[q - cw]) / 2)
    }
    if (g.length < 8) continue
    g.sort((x, y) => x - y)
    out[j * n + i] = smooth(0.03, 0.12, g[g.length >> 1])
  }
  return out
}

/** Gaussian over an n x n map with clamped edges, sigma in cells per axis. */
function gauss(src: Float32Array, n: number, sx: number, sy: number): Float32Array {
  const kern = (s: number) => {
    const r = Math.max(1, Math.ceil(2.5 * s)), w = new Float32Array(2 * r + 1)
    for (let k = -r; k <= r; k++) w[k + r] = Math.exp(-(k * k) / (2 * s * s))
    return { r, w }
  }
  const kx = kern(Math.max(0.3, sx)), ky = kern(Math.max(0.3, sy))
  const t = new Float32Array(n * n), o = new Float32Array(n * n)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let s = 0, ws = 0
    for (let k = -kx.r; k <= kx.r; k++) { const xx = x + k; if (xx < 0 || xx >= n) continue; s += src[y * n + xx] * kx.w[k + kx.r]; ws += kx.w[k + kx.r] }
    t[y * n + x] = s / ws
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let s = 0, ws = 0
    for (let k = -ky.r; k <= ky.r; k++) { const yy = y + k; if (yy < 0 || yy >= n) continue; s += t[yy * n + x] * ky.w[k + ky.r]; ws += ky.w[k + ky.r] }
    o[y * n + x] = s / ws
  }
  return o
}

/** Sigma of the broad light, in tile widths: wide enough that a tapestry's patches average out, narrow enough to keep a lamp's falloff. */
const BROAD_TILES = 3
/**
 * The wall light map with surface pattern taken out. Where the wall is plain, the map is the light and stays as it
 * is. Where it carries a pattern, the map's brightness and colour there are the wall's surface, not the light, so
 * they give way to a low-pass of the map at about three tile widths (brightness in log, colour as ratios to it): the
 * broad gradients and a lamp's falloff remain, the tapestry's drawing does not. Alpha holds how plain the wall is
 * (1 = plain), which gates the composite's fine shading the same way.
 */
function broadLight(raw: Float32Array, n: number, pattern: Float32Array, tileCells: [number, number]): Float32Array {
  const N = n * n, Y = new Float32Array(N), cr = new Float32Array(N), cg = new Float32Array(N), cb = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    const y = Math.max(1e-5, 0.2126 * raw[4 * i] + 0.7152 * raw[4 * i + 1] + 0.0722 * raw[4 * i + 2])
    Y[i] = Math.log(y); cr[i] = raw[4 * i] / y; cg[i] = raw[4 * i + 1] / y; cb[i] = raw[4 * i + 2] / y
  }
  const [tx, ty] = tileCells
  const Yb = gauss(Y, n, BROAD_TILES * tx, BROAD_TILES * ty)
  const [rb, gb, bb] = [cr, cg, cb].map(c => gauss(c, n, 1.5 * BROAD_TILES * tx, 1.5 * BROAD_TILES * ty))
  const P = gauss(pattern, n, 0.5 * tx, 0.5 * ty)
  const out = new Float32Array(N * 4)
  for (let i = 0; i < N; i++) {
    const p = Math.min(1, P[i] * 1.25), y = Math.exp(Y[i] + (Yb[i] - Y[i]) * p)
    out[4 * i] = y * (cr[i] + (rb[i] - cr[i]) * p)
    out[4 * i + 1] = y * (cg[i] + (gb[i] - cg[i]) * p)
    out[4 * i + 2] = y * (cb[i] + (bb[i] - cb[i]) * p)
    out[4 * i + 3] = 1 - p
  }
  return out
}

/** Identity of a plate's render: its images, corners and light colour. */
function plateKey(plate: WallPlate | null): string {
  if (!plate) return ''
  const corners = plate.wall.corners.map(c => c.map(v => v.toFixed(1)).join(',')).join(';')
  return `${plate.id}|${plate.background.src}|${plate.foreground?.src ?? ''}|${plate.light.layer?.src ?? ''}|${plate.light.sun?.src ?? ''}|${plate.light.tint?.src ?? ''}|${occSrc(plate) ?? ''}|${(plate.wall.paint ?? []).join(',')}|${corners}|${plate.light.colourK}`
}

/** The plate's contact occlusion layer (format v1.1), when it has one. */
const occSrc = (plate: WallPlate) => (plate.light as WallPlate['light'] & { occlusion?: { src: string } }).occlusion?.src

/**
 * The occlusion map's open-wall level: the median inside the corners, where most of the wall is open. A map whose
 * open wall sits a little under 255 then leaves open wall exactly as it was.
 */
function openLevel(im: HTMLImageElement, plate: WallPlate): number {
  const H = homography([[0, 0], [1, 0], [1, 1], [0, 1]], plate.wall.corners)
  const k = Math.min(1, 512 / Math.max(im.naturalWidth, im.naturalHeight))
  const cw = Math.max(2, Math.round(im.naturalWidth * k)), ch = Math.max(2, Math.round(im.naturalHeight * k))
  const cv = document.createElement('canvas')
  cv.width = cw; cv.height = ch
  const ctx = cv.getContext('2d', { willReadFrequently: true })
  if (!H || !ctx) return 1
  ctx.drawImage(im, 0, 0, cw, ch)
  let d: Uint8ClampedArray
  try { d = ctx.getImageData(0, 0, cw, ch).data } catch { return 1 }
  const v: number[] = []
  for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) {
    const [x, y] = applyH(H, (i + 0.5) / 32, (j + 0.5) / 32)
    const px = Math.floor(x * cw / plate.image.width), py = Math.floor(y * ch / plate.image.height)
    if (px >= 0 && py >= 0 && px < cw && py < ch) v.push(d[4 * (py * cw + px)])
  }
  if (!v.length) return 1
  v.sort((a, b) => a - b)
  return Math.max(0.5, v[v.length >> 1] / 255)
}

/** Share of the key light the shade fill keeps, without shadows, when a plate has a sun map. */
const FILL_KEY_SHARE = 0.08

const isSmallScreen = () => typeof window !== 'undefined' && window.innerWidth * (window.devicePixelRatio || 1) < 1700

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const im = new Image()
    im.decoding = 'async'
    im.onload = () => resolve(im)
    im.onerror = () => reject(new Error(`Could not load ${src}`))
    im.src = src
  })
}

/**
 * Radiance of a flat, white, matt patch of wall under the lights addLights() builds, per channel, measured by rendering
 * one with three.js itself (so it stays right if the lights change). Dividing the tile render by this leaves the tile's
 * own colour times its relief shading. Cached per light.
 */
const flatCache = new Map<string, T.Vector3>()
function plateLights(scene: T.Scene, l: WallPlate['light'], target: T.Vector3, span: number, soft: boolean) {
  const key = addLights(scene, { azimuthDeg: l.azimuthDeg, elevationDeg: l.elevationDeg, color: '#ffffff',
    intensity: l.intensity, ambient: l.ambient, ambientColor: '#ffffff' }, target, span)
  if (soft) {
    // Let the existing diffuse fill reach across vertical grooves under the overhead key.
    // Keeping the same light count avoids compiling another material when a photo is placed.
    const fill = scene.children.find(child => child instanceof T.HemisphereLight)
    if (fill) {
      fill.position.set(-1, 0.25, 0)
      fill.groundColor.set(0)
      fill.intensity = 2.4 * l.ambient
    }
  }
  return key
}

function flatWhite(renderer: T.WebGLRenderer, l: WallPlate['light'], soft = false): T.Vector3 {
  const id = [l.azimuthDeg, l.elevationDeg, l.intensity, l.ambient, Number(soft)].map(v => v.toFixed(2)).join('|')
  const hit = flatCache.get(id)
  if (hit) return hit
  const scene = new T.Scene()
  const mat = new T.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0 })
  const plane = new T.Mesh(new T.PlaneGeometry(1, 1), mat)
  scene.add(plane)
  const key = plateLights(scene, l, new T.Vector3(), 1, soft)
  key.castShadow = false
  const cam = new T.OrthographicCamera(-0.1, 0.1, 0.1, -0.1, 0.1, 10)
  cam.position.set(0, 0, 3)
  cam.lookAt(0, 0, 0)
  const rt = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType })
  const prev = renderer.getRenderTarget()
  renderer.setRenderTarget(rt)
  renderer.setClearColor(0x000000, 0)
  renderer.clear()
  renderer.render(scene, cam)
  const buf = new Uint16Array(4 * 4 * 4)
  let out = new T.Vector3(0.6, 0.6, 0.6)
  try {
    renderer.readRenderTargetPixels(rt, 0, 0, 4, 4, buf)
    const v = [0, 1, 2].map(c => { let s = 0; for (let i = 0; i < 16; i++) s += T.DataUtils.fromHalfFloat(buf[4 * i + c]); return s / 16 })
    if (v.every(x => Number.isFinite(x) && x > 1e-3)) out = new T.Vector3(v[0], v[1], v[2])
  } catch {
    // Some browsers cannot read half floats back; keep the estimate.
  }
  renderer.setRenderTarget(prev)
  rt.dispose(); key.dispose(); plane.geometry.dispose(); mat.dispose()
  flatCache.set(id, out)
  return out
}

const PlateView = forwardRef<PlateViewHandle, Props>(function PlateView(props, ref) {
  const host = useRef<HTMLDivElement>(null)
  // drawnKey: the plate whose images were last drawn; reported: the plate whose ready was last announced.
  // unavailable: this view has no renderer or no tile material, so it can never draw; it reports failed, never loading.
  const st = useRef<{ renderer?: T.WebGLRenderer; loaded?: Loaded; draw?: (snapshot?: number) => void; drawnKey?: string; reported?: string; unavailable?: boolean; hit?: Hit }>({})
  const latest = useRef(props)
  latest.current = props
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')

  // One CPU copy of the plate's mask per image, made on the first tap; a painted mask is read straight from its canvas.
  const fgRead = useRef<{ src: unknown; data: ImageData } | null>(null)
  const inFront = (u: number, v: number) => {
    const painted = latest.current.foregroundCanvas
    const src = painted ?? st.current.loaded?.fgImg ?? null
    if (!src || src.width < 1 || src.height < 1) return false
    const x = Math.min(src.width - 1, Math.max(0, Math.floor(u * src.width)))
    const y = Math.min(src.height - 1, Math.max(0, Math.floor(v * src.height)))
    if (painted) return (painted.getContext('2d')?.getImageData(x, y, 1, 1).data[0] ?? 0) >= 128
    if (fgRead.current?.src !== src) {
      const c = document.createElement('canvas')
      c.width = src.width; c.height = src.height
      const g = c.getContext('2d', { willReadFrequently: true })
      if (!g) return false
      g.drawImage(src, 0, 0)
      fgRead.current = { src, data: g.getImageData(0, 0, c.width, c.height) }
    }
    return fgRead.current.data.data[(y * src.width + x) * 4] >= 128
  }
  useImperativeHandle(ref, () => ({
    wallPointAt(clientX: number, clientY: number) {
      const h = st.current.hit, el = host.current
      if (!h || !el || st.current.drawnKey !== plateKey(latest.current.plate)) return null
      const r = el.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) return null
      const fx = (clientX - r.left) / r.width, fy = (clientY - r.top) / r.height
      if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return null
      // The same chain as the composite: photo pixel, residual, tile render coordinate, then the camera ray onto the wall.
      const pp: [number, number] = [((h.offX + fx * h.cw) / h.fullW) * h.iw, ((h.offY + fy * h.ch) / h.fullH) * h.ih]
      // Something in front of the wall here (the desk, a sofa, a painted-back plant): the tap is on that, not a tile.
      if (inFront(pp[0] / h.iw, pp[1] / h.ih)) return null
      const rp = h.res ? applyH(h.res as Parameters<typeof applyH>[0], pp[0], pp[1]) : pp
      const tx = (rp[0] / h.iw - h.offX / h.fullW) / (h.cw / h.fullW)
      const ty = 1 - (rp[1] / h.ih - h.offY / h.fullH) / (h.ch / h.fullH)
      const near = new T.Vector3(tx * 2 - 1, ty * 2 - 1, -1).unproject(h.cam)
      const far = new T.Vector3(tx * 2 - 1, ty * 2 - 1, 1).unproject(h.cam)
      const dz = far.z - near.z
      if (Math.abs(dz) < 1e-9) return null
      const t = -near.z / dz
      if (t < 0) return null
      const x = near.x + (far.x - near.x) * t, y = near.y + (far.y - near.y) * t
      if (x < 0 || y < 0 || x > h.W || y > h.H) return null
      return [x * 1000, y * 1000]
    },
    async snapshot() {
      await markFonts()
      const s = st.current
      // Only a picture of the plate asked for now: never the previous room while the new one loads or after it failed.
      const want = plateKey(latest.current.plate)
      if (!want || !s.renderer || !s.loaded || !s.draw || s.loaded.key !== want || s.drawnKey !== want) return null
      s.drawnKey = undefined
      s.draw(1600)
      if (s.drawnKey !== want) { s.draw(); return null }
      const stamp = latest.current.stamp
      const url = stampCanvas(s.renderer.domElement, stamp ? { ...stamp } : undefined)
      s.draw()
      return url
    },
    async still(long: number) {
      const s = st.current
      const plate = latest.current.plate
      const want = plateKey(plate)
      if (!plate || !want || !s.renderer || !s.loaded || !s.draw || s.loaded.key !== want || s.drawnKey !== want) return null
      const side = Math.max(2, Math.min(long, Math.max(s.loaded.img.w, s.loaded.img.h)))
      s.drawnKey = undefined
      s.draw(side)
      if (s.drawnKey !== want) { s.draw(); return null }
      const src = s.renderer.domElement
      const canvas = document.createElement('canvas')
      canvas.width = src.width
      canvas.height = src.height
      canvas.getContext('2d')?.drawImage(src, 0, 0)
      s.draw()
      // The wall's corners are in the plate's image pixels; the still is that image scaled.
      const k = canvas.width / plate.image.width
      const c = plate.wall.corners
      const focus: [number, number] = [((c[0][0] + c[1][0] + c[2][0] + c[3][0]) / 4) * k, ((c[0][1] + c[1][1] + c[2][1] + c[3][1]) / 4) * k]
      return { canvas, focus }
    },
  }))

  // Renderer and composite pass, once.
  useEffect(() => {
    const el = host.current
    if (!el) return
    let renderer: T.WebGLRenderer
    try { renderer = new T.WebGLRenderer({ antialias: false, preserveDrawingBuffer: false }) } catch { el.dataset.failed = '1'; st.current.unavailable = true; latest.current.onStatus?.('failed'); return }
    st.current.unavailable = false
    trackRenderer(renderer)
    renderer.setPixelRatio(1)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = T.PCFShadowMap
    renderer.localClippingEnabled = true
    renderer.domElement.style.cssText = 'width:100%;height:100%;display:block'
    el.prepend(renderer.domElement)
    st.current.renderer = renderer
    const blank = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
    blank.needsUpdate = true
    // One shadow catcher material for the view's life: a new one per rebuild would compile its shaders again on every tap.
    const catcherMat = new T.ShadowMaterial({ opacity: 0.42 })
    const v2 = () => new T.Vector2()
    const comp = new T.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
      uniforms: {
        tBg: { value: blank }, tTiles: { value: blank }, tFg: { value: blank }, tLayer: { value: blank }, tWall: { value: blank },
        tKey: { value: blank }, tSun: { value: blank }, tTint: { value: blank }, hasSun: { value: 0 }, hasTint: { value: 0 }, tOcc: { value: blank }, hasOcc: { value: 0 }, occOpen: { value: 1 },
        uEfKey: { value: new T.Vector3(1, 1, 1) }, uEfFill: { value: new T.Vector3(1, 1, 1) },
        visitor: { value: 0 }, hasFg: { value: 0 }, hasLayer: { value: 0 }, layerMean: { value: 0.5 }, grain: { value: 0.01 }, uContact: { value: 0 }, uMargin: { value: 0 }, uShadeR: { value: 0 },
        uEf: { value: new T.Vector3(1, 1, 1) }, uIllum: { value: new T.Vector3(1, 1, 1) }, uWallMean: { value: new T.Vector3(0.5, 0.5, 0.5) },
        uOff: { value: v2() }, uScale: { value: new T.Vector2(1, 1) }, uImg: { value: new T.Vector2(1, 1) }, uBlur: { value: v2() },
        uRes: { value: new T.Matrix3() }, uWallH: { value: new T.Matrix3() },
        uQuad: { value: [v2(), v2(), v2(), v2()] }, uQuadSign: { value: 1 },
      },
    })
    const quad = new T.Mesh(new T.PlaneGeometry(2, 2), comp)
    const quadScene = new T.Scene()
    quadScene.add(quad)
    const quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    let rt: T.WebGLRenderTarget | null = null
    // Key light only, when the plate has a sun map.
    let rtKey: T.WebGLRenderTarget | null = null
    // What the tile render in rt was made from: painting the mask only re-runs the composite, not the tiles.
    let rtMade: { key: string; refs: unknown[] } | null = null
    let fgCanvasTex: T.CanvasTexture | null = null
    let tile: Awaited<ReturnType<typeof getTileMaterial>> | null = null
    let alive = true
    getTileMaterial().then(t => { if (alive) { tile = t; st.current.draw?.() } }).catch(() => { if (!alive) return; el.dataset.failed = '1'; st.current.unavailable = true; latest.current.onStatus?.('failed') })

    const setMat3 = (m: T.Matrix3, h: number[]) => m.set(h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], h[8])

    let stopReveal: (() => void) | undefined
    st.current.draw = (snapshotLong?: number) => {
      // Resize, replacement and snapshots always use the complete field.
      stopReveal?.()
      const p = latest.current, L = st.current.loaded
      if (!tile || !L || !p.plate || !p.geometry || !p.layout || el.clientWidth < 2) return
      // The images loaded belong to an earlier plate: keep them off the new one.
      if (L.key !== plateKey(p.plate)) return
      const plate = p.plate
      // At rest in a zoomed view (detail over 1) the plate is drawn that much finer, up to the size of the photo itself.
      const base = Math.min(1.75, window.devicePixelRatio || 1), side = Math.max(el.clientWidth, el.clientHeight)
      const dpr = Math.max(base, Math.min(base * (p.detail ?? 1), (isSmallScreen() ? 1600 : 2560) / side))
      let cw: number, ch: number, fullW: number, fullH: number, offX: number, offY: number
      if (snapshotLong) {
        const k = snapshotLong / Math.max(L.img.w, L.img.h)
        cw = fullW = Math.round(L.img.w * k); ch = fullH = Math.round(L.img.h * k); offX = offY = 0
      } else {
        cw = Math.round(el.clientWidth * dpr); ch = Math.round(el.clientHeight * dpr)
        const s = Math.max(cw / L.img.w, ch / L.img.h)
        fullW = L.img.w * s; fullH = L.img.h * s; offX = (fullW - cw) / 2; offY = (fullH - ch) / 2
      }
      renderer.setSize(cw, ch, false)
      const iw = plate.image.width, ih = plate.image.height
      const corners = plate.wall.corners
      const solved = solveCamera(corners, plate.wall.widthM, plate.wall.heightM, iw, ih, plate.camera?.verticalFovDeg)
      if (!solved) return
      const cam = solved.camera
      // Where the solved camera puts the wall corners, in photo pixels; the residual maps the visitor's corners onto them.
      const W = plate.wall.widthM, H = plate.wall.heightM
      const proj = ([[0, H], [W, H], [W, 0], [0, 0]] as const).map(([x, y]) => {
        const v = new T.Vector3(x, y, 0).project(cam)
        return [((v.x + 1) / 2) * iw, ((1 - v.y) / 2) * ih] as [number, number]
      })
      const res = homography(corners, proj)
      const toUnit = homography(corners, [[0, 0], [1, 0], [1, 1], [0, 1]])
      el.dataset.fit = proj.map((q, i) => Math.hypot(q[0] - corners[i][0], q[1] - corners[i][1]).toFixed(2)).join(',')
      cam.setViewOffset(fullW, fullH, offX, offY, cw, ch)
      cam.updateProjectionMatrix()
      if (!snapshotLong) { cam.updateMatrixWorld(); st.current.hit = { cam: cam.clone(), res, iw, ih, cw, ch, fullW, fullH, offX, offY, W, H } }
      if (!rt || rt.width !== cw || rt.height !== ch) { rt?.dispose(); rt = new T.WebGLRenderTarget(cw, ch, { samples: 4, type: T.HalfFloatType }) }
      const sunOn = !!L.sun
      if (sunOn && (!rtKey || rtKey.width !== cw || rtKey.height !== ch)) { rtKey?.dispose(); rtKey = new T.WebGLRenderTarget(cw, ch, { samples: 4, type: T.HalfFloatType }) }

      // Neutral white light: the photo supplies colour and level in the composite.
      const light = p.light ?? plate.light
      const soft = plate.kind === 'visitor' && !!p.softOverhead
      const madeKey = [soft, cw, ch, offX, offY, fullW, fullH, iw, ih, p.seed, JSON.stringify(plate.wall), plate.camera?.verticalFovDeg, JSON.stringify(light), sunOn].join('|')
      // With a sun map: key alone, and a fill that never drops to nothing (the tiles in shade still show their relief).
      // The fill keeps a little of the key's direction (shadow-free), so the relief still has form in shade.
      const keyLight = { ...light, intensity: light.intensity * (1 - FILL_KEY_SHARE), ambient: 0 }
      const fillLight = { ...light, intensity: light.intensity * FILL_KEY_SHARE, ambient: Math.max(light.ambient, 0.15) }
      // The flat white patches are read back from the GPU (cached per light): read them before the tiles are drawn,
      // so the read waits only for this tiny render, not for the whole tile pass.
      const ef = flatWhite(renderer, light, soft)
      const efKey = sunOn ? flatWhite(renderer, keyLight) : null, efFill = sunOn ? flatWhite(renderer, fillLight) : null
      const madeRefs = [tile, p.geometry, p.layout, p.finishes, p.stages]
      const reveal = !snapshotLong && p.layout.cells.length > 1 && p.reveal?.pending() ? p.reveal : undefined
      let play: (() => void) | undefined
      const reuse = !reveal && !snapshotLong && !!rtMade && rtMade.key === madeKey && madeRefs.every((r, i) => r === rtMade!.refs[i])
      const disposers: (() => void)[] = []
      if (!reuse) {
        const scene = new T.Scene()
        ;(tile.material as T.MeshStandardMaterial).clippingPlanes = wallClip(W, H)
        const field = buildField(p.geometry, tile, p.layout, p.finishes, p.seed, 0, 0, p.stages)
        // The catcher runs a little past the tiled area so the outer tiles' shadows land on the wall.
        const pad = Math.max(W, H) * 0.08
        const catcher = new T.Mesh(new T.PlaneGeometry(W + 2 * pad, H + 2 * pad), catcherMat)
        catcher.position.set(W / 2, H / 2, 0)
        catcher.receiveShadow = true
        // Separate scenes keep the key and fill environment intensities independent.
        const lightsFor = (pass: T.Scene, l: WallPlate['light']) => plateLights(pass, l, new T.Vector3(W / 2, H / 2, 0), Math.max(W, H) * 1.2, soft)
        const direct = sunOn ? new T.Scene() : null
        const sun = direct && lightsFor(direct, keyLight)
        const key = lightsFor(scene, sunOn ? fillLight : light)
        if (sunOn) key.castShadow = false
        const renderPass = (pass: T.Scene, target: T.WebGLRenderTarget) => {
          pass.add(field, catcher)
          renderer.setRenderTarget(target)
          renderer.setClearColor(0x000000, 0)
          renderer.clear()
          renderer.render(pass, cam)
        }
        const target = rt
        const renderTiles = () => {
          if (direct && rtKey) renderPass(direct, rtKey)
          renderPass(scene, target)
        }
        if (reveal) {
          const material = tile
          const layout = p.layout
          const clip = wallClip(W, H)
          const paint = () => {
            // Other canvases share the material and geometry.
            bindFinish(field)
            material.setLayout(p.seed, layout.cols)
            material.material.clippingPlanes = clip
            renderTiles()
            renderer.setRenderTarget(null)
            renderer.render(quadScene, quadCam)
          }
          play = () => {
            stopReveal = reveal.finish
            reveal.play(field, layout, paint, () => {
              stopReveal = undefined
              paint()
              disposers.forEach(f => f())
            })
          }
        }
        if (!play) renderTiles()
        if (!play && el.dataset.debug === '1') {
          const n = 48, buf = new Uint16Array(n * n * 4)
          try {
            const cv = new T.Vector3(W / 2, H / 2, 0).project(cam)
            const rx = ((cv.x + 1) / 2) * cw, ry = ((cv.y + 1) / 2) * ch
            renderer.readRenderTargetPixels(rt, Math.max(0, Math.round(rx - n / 2)), Math.max(0, Math.round(ry - n / 2)), n, n, buf)
            const acc = [0, 0, 0]; let cnt = 0
            for (let i = 0; i < n * n; i++) { if (T.DataUtils.fromHalfFloat(buf[4 * i + 3]) < 0.99) continue; for (let c = 0; c < 3; c++) acc[c] += T.DataUtils.fromHalfFloat(buf[4 * i + c]); cnt++ }
            el.dataset.tilemean = acc.map(v => (v / Math.max(1, cnt)).toFixed(3)).join(',') + '|' + cnt
          } catch { /* debug only */ }
        }
        renderer.setRenderTarget(null)
        disposers.push(() => field.dispose(), () => sun?.dispose(), () => key.dispose(), () => catcher.geometry.dispose())
        rtMade = snapshotLong ? null : { key: madeKey, refs: madeRefs }
      }

      let fgTex: T.Texture | null = L.fg
      if (p.foregroundCanvas) {
        if (!fgCanvasTex || fgCanvasTex.image !== p.foregroundCanvas) { fgCanvasTex?.dispose(); fgCanvasTex = new T.CanvasTexture(p.foregroundCanvas) }
        fgCanvasTex.needsUpdate = true
        fgTex = fgCanvasTex
      }
      const S = L.stats
      const u = comp.uniforms
      u.tBg.value = L.bg; u.tTiles.value = rt.texture; u.tWall.value = L.wall
      u.tLayer.value = L.layer ?? blank; u.hasLayer.value = L.layer ? 1 : 0; u.layerMean.value = S.layerMean
      u.visitor.value = plate.kind === 'visitor' ? 1 : 0
      u.tFg.value = fgTex ?? blank; u.hasFg.value = fgTex ? 1 : 0
      ;(u.uEf.value as T.Vector3).copy(ef)
      u.hasSun.value = sunOn && rtKey ? 1 : 0
      u.tSun.value = L.sun ?? blank
      u.tKey.value = sunOn && rtKey ? rtKey.texture : blank
      if (efKey && efFill) { (u.uEfKey.value as T.Vector3).copy(efKey); (u.uEfFill.value as T.Vector3).copy(efFill) }
      u.tTint.value = L.tint ?? blank
      u.hasTint.value = L.tint ? 1 : 0
      u.tOcc.value = L.occ ?? blank
      u.hasOcc.value = L.occ ? 1 : 0
      u.occOpen.value = L.occOpen
      el.dataset.ef = (u.uEf.value as T.Vector3).toArray().map(v => v.toFixed(3)).join(',')
      ;(u.uIllum.value as T.Vector3).set(...adjustWarmth(S.illum, plate.kind === 'visitor' ? p.warmth ?? 0 : 0))
      ;(u.uWallMean.value as T.Vector3).set(...S.wallMean)
      u.grain.value = plate.look?.grain ?? S.grain
      const rtPerPhotoPx = fullW / iw
      const blur = Math.max(0.35, (plate.look?.blurPx ?? S.blurPx) * 0.9) * rtPerPhotoPx
      ;(u.uBlur.value as T.Vector2).set(blur / cw, blur / ch)
      // Contact shade and relief allowance scale with the tiles' size in the photo.
      const tilePx = Math.hypot(proj[1][0] - proj[0][0], proj[1][1] - proj[0][1]) / Math.max(1, W / 0.3)
      u.uContact.value = Math.max(1.5, tilePx * 0.06)
      u.uMargin.value = Math.max(1, tilePx * 0.08)
      // Fine shading is read over a few photo pixels: wider than the wall's grain, narrower than a shelf's shadow.
      u.uShadeR.value = Math.max(2, Math.max(iw, ih) * 0.004)
      u.uOff.value.set(offX / fullW, offY / fullH)
      u.uScale.value.set(cw / fullW, ch / fullH)
      u.uImg.value.set(iw, ih)
      if (res) setMat3(u.uRes.value as T.Matrix3, res); else (u.uRes.value as T.Matrix3).identity()
      if (toUnit) setMat3(u.uWallH.value as T.Matrix3, toUnit)
      corners.forEach(([x, y], i) => (u.uQuad.value as T.Vector2[])[i].set(x, y))
      let area = 0
      for (let i = 0; i < 4; i++) { const a = corners[i], b = corners[(i + 1) % 4]; area += a[0] * b[1] - b[0] * a[1] }
      // Image y points down, so a clockwise-on-screen quad has positive area here.
      u.uQuadSign.value = area >= 0 ? 1 : -1
      if (play) play()
      else renderer.render(quadScene, quadCam)
      st.current.drawnKey = L.key
      if (!snapshotLong && st.current.reported !== L.key) { st.current.reported = L.key; p.onStatus?.('ready') }
      if (!stopReveal) disposers.forEach(f => f())
    }
    const ro = new ResizeObserver(() => st.current.draw?.())
    ro.observe(el)
    return () => {
      stopReveal?.()
      alive = false; ro.disconnect()
      rt?.dispose(); rtKey?.dispose(); fgCanvasTex?.dispose(); comp.dispose(); quad.geometry.dispose(); blank.dispose(); catcherMat.dispose()
      const L = st.current.loaded
      if (L) { L.bg.dispose(); L.fg?.dispose(); L.layer?.dispose(); L.sun?.dispose(); L.tint?.dispose(); L.occ?.dispose(); L.wall.dispose() }
      st.current.loaded = undefined
      releaseRenderer(renderer); renderer.domElement.remove(); st.current.renderer = undefined
    }
  }, [])

  // Load only the selected plate's images; measure the photo's light, colour, grain and softness once.
  const plate = props.plate
  const key = plateKey(plate)
  useEffect(() => {
    if (!plate) return
    // Without a renderer nothing can be drawn, so the plate is reported failed at once (the brief then sends a plain wall).
    if (st.current.unavailable) { latest.current.onStatus?.('failed'); return }
    let cancelled = false
    setStatus('loading')
    st.current.reported = undefined
    latest.current.onStatus?.('loading')
    const bgSrc = isSmallScreen() && plate.background.srcSmall ? plate.background.srcSmall : plate.background.src
    const opt = (src?: string) => (src ? loadImage(src) : null)
    Promise.all([loadImage(bgSrc), opt(plate.foreground?.src), opt(plate.light.layer?.src), opt(plate.light.sun?.src), opt(plate.light.tint?.src), opt(occSrc(plate))])
      .then(([bgIm, fgIm, layerIm, sunIm, tintIm, occIm]) => {
        if (cancelled) return
        const stats = measurePhoto(plate, bgIm, fgIm, layerIm)
        const tex = (src: TexImageSource, srgb: boolean) => {
          const t = new T.Texture(src as HTMLImageElement)
          t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace
          t.minFilter = T.LinearFilter
          t.generateMipmaps = false
          t.needsUpdate = true
          return t
        }
        // A visitor photo (no light layer): the light map keeps only broad light where the wall carries a pattern.
        const lay = latest.current.layout
        const tileM = lay && lay.cols ? lay.wallWidthMm / lay.cols / 1000 : 0.3
        const pattern = layerIm ? null : patternMap(bgIm, bgIm.naturalWidth, bgIm.naturalHeight, plate, stats.wallN)
        const broad = pattern ? { pattern, tileCells: [stats.wallN * tileM / plate.wall.widthM, stats.wallN * tileM / plate.wall.heightM] as [number, number] } : null
        const wall = new T.DataTexture(broad ? broadLight(stats.wallMap, stats.wallN, broad.pattern, broad.tileCells) : stats.wallMap, stats.wallN, stats.wallN, T.RGBAFormat, T.FloatType)
        wall.minFilter = wall.magFilter = T.LinearFilter
        wall.wrapS = wall.wrapT = T.ClampToEdgeWrapping
        wall.needsUpdate = true
        const old = st.current.loaded
        st.current.loaded = { key, bg: tex(bgIm, true), fg: fgIm ? tex(fgIm, false) : null, fgImg: (fgIm as Loaded['fgImg']) ?? null, layer: layerIm ? tex(layerIm, false) : null, sun: sunIm ? tex(sunIm, false) : null, tint: tintIm ? tex(tintIm, true) : null, occ: occIm ? tex(occIm, false) : null, occOpen: occIm ? openLevel(occIm, plate) : 1, wall, broad, stats, img: { w: plate.image.width, h: plate.image.height } }
        if (old) { old.bg.dispose(); old.fg?.dispose(); old.layer?.dispose(); old.sun?.dispose(); old.tint?.dispose(); old.occ?.dispose(); old.wall.dispose() }
        if (host.current) host.current.dataset.stats = JSON.stringify({ illum: stats.illum.map(v => +v.toFixed(3)), wallMean: stats.wallMean.map(v => +v.toFixed(3)), white: +stats.white.toFixed(3), grain: +stats.grain.toFixed(4), blurPx: +stats.blurPx.toFixed(2) })
        setStatus('ready')
        st.current.draw?.()
      })
      .catch(() => {
        if (cancelled) return
        setStatus('error')
        // Clear the previous room off the canvas: the note says this one could not be loaded.
        const r = st.current.renderer
        if (r) { r.setRenderTarget(null); r.setClearColor(0x000000, 1); r.clear() }
        latest.current.onStatus?.('failed')
      })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(() => { st.current.draw?.() }, [props.geometry, props.layout, props.finishes, props.stages, props.seed, props.light, props.warmth, props.softOverhead, props.maskVersion, props.foregroundCanvas, props.plate, props.detail, props.reveal])

  // After painting settles, light the tiles from the wall around what was brushed forward, not from the object itself.
  useEffect(() => {
    const fgc = props.foregroundCanvas
    if (props.plate?.kind !== 'visitor') return
    if (!fgc && !st.current.loaded) return
    const plate = props.plate
    const t = window.setTimeout(() => {
      const L = st.current.loaded
      if (!L || L.key !== key) return
      const map = fgc ? wallMapWithMask(plate, L.bg.image as CanvasImageSource, fgc) : L.stats.wallMap
      if (!map) return
      ;(L.wall.image.data as Float32Array).set(L.broad ? broadLight(map, L.stats.wallN, L.broad.pattern, L.broad.tileCells) : map)
      L.wall.needsUpdate = true
      st.current.draw?.()
    }, fgc ? 350 : 0)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.maskVersion, props.foregroundCanvas, key])

  return (
    <div ref={host} className={props.className} style={{ position: 'absolute', inset: 0 }} data-status={status}>
      {status === 'loading' && <span className="td-plate-note">Loading the room</span>}
      {status === 'error' && <span className="td-plate-note">This room could not be loaded.</span>}
      <span className="td-tag" aria-hidden="true">{VISUALISATION_TAG}</span>
    </div>
  )
})
export default PlateView
