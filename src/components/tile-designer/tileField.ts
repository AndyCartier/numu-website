/**
 * Shared three.js pieces for every tile view: the material (one instance for the page), the instanced tile field,
 * wall clipping and lights. Wall coordinates: metres, wall plane z = 0, tiles' relief towards +z.
 */
import * as T from 'three'
import type { FinishId, LightSpec, WallLayout } from '@/lib/tile-designer/types'
import { hash2i } from '@/lib/tile-designer/noise'
import { wallAnchor } from '@/lib/tile-designer/layout'
import { createTileMaterial, type SeededTile } from '@/lib/tile-designer/look/material'

const FINISH_CODE: Record<FinishId, number> = { ivory: 0, rust: 1, dark: 2 }

let materialPromise: Promise<SeededTile> | null = null
export function getTileMaterial() {
  materialPromise ??= createTileMaterial({ colour: '/tile-designer/palmyco-colour.jpg', height: '/tile-designer/palmyco-height.jpg' }).then(t => { watchShared([t.material, t.depthMaterial, t.bakeMaterial, t.growMaterial]); return t })
  materialPromise.catch(() => { materialPromise = null })
  return materialPromise
}

/*
 * A renderer leaves a 'dispose' listener on every material it draws and on the environment map it prefilters, and
 * renderer.dispose() does not take them off. The tile material and the studio environment live for the whole page,
 * so each closed view (a close-up, a room) kept its dead renderer and canvas alive through those listeners. Views register their renderer here: the listeners added while it draws are
 * noted, and releaseRenderer() takes them off before disposing.
 */
type Shared = T.Material | T.Texture
type Listener = Parameters<T.Material['removeEventListener']>[1]
const owned = new WeakMap<T.WebGLRenderer, [Shared, Listener][]>()
let drawing: T.WebGLRenderer | null = null
const watched = new WeakSet<Shared>()
function watchShared(objects: Shared[]) {
  for (const m of objects) {
    if (!m || watched.has(m)) continue
    watched.add(m)
    const add = (m as T.Material).addEventListener.bind(m)
    const watch = (type: 'dispose', fn: Listener) => {
      if (type === 'dispose' && drawing) owned.get(drawing)?.push([m, fn])
      add(type, fn)
    }
    ;(m as { addEventListener: unknown }).addEventListener = watch
  }
}
/** Notes which shared-material listeners this renderer adds as it draws (see releaseRenderer). */
export function trackRenderer(renderer: T.WebGLRenderer) {
  owned.set(renderer, [])
  const render = renderer.render.bind(renderer)
  renderer.render = (scene, camera) => {
    const prev = drawing
    drawing = renderer
    try { render(scene, camera) } finally { drawing = prev }
  }
}
/**
 * Frees a view's renderer: its listeners come off the shared materials, its GPU resources are disposed now, and its
 * context is lost once the browser is idle (losing a context blocks for a moment, so it never delays the next view's
 * first frame). The caller removes the canvas.
 */
export function releaseRenderer(renderer: T.WebGLRenderer) {
  for (const [m, fn] of owned.get(renderer) ?? []) (m as T.Material).removeEventListener('dispose', fn)
  owned.delete(renderer)
  renderer.dispose()
  const lose = () => renderer.forceContextLoss()
  if (window.requestIdleCallback) window.requestIdleCallback(lose, { timeout: 1000 })
  else window.setTimeout(lose, 200)
}

/** Unit vector from the wall towards the light (see LightSpec in types.ts). */
export function lightDirection(azimuthDeg: number, elevationDeg: number) {
  const az = (azimuthDeg * Math.PI) / 180, el = (elevationDeg * Math.PI) / 180
  return new T.Vector3(Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)).normalize()
}

/**
 * Instanced tiles for a wall. Layout centres are mm from the wall's bottom-left; `originX` and `originY` place that corner in metres.
 * Instance order is bottom-left first, across each row, as the seeded material expects.
 */
export function buildField(geometry: T.BufferGeometry, tile: SeededTile, layout: WallLayout, finishes: Record<string, FinishId>, seed: number, originX = 0, originY = 0, stages?: Record<string, number>) {
  const cells = [...layout.cells].sort((a, b) => a.row - b.row || a.col - b.col)
  const keys = cells.map(c => `${c.col},${c.row}`)
  const codes = keys.map(key => stages?.[key] ?? FINISH_CODE[finishes[key] ?? 'ivory'])
  finishPerTile(tile)
  // Every view reads the finish per tile, one tone or mixed, so the shader never changes when a tile does.
  const finishAttr = new T.InstancedBufferAttribute(new Float32Array(codes.length ? codes : [0]), 1)
  geometry.setAttribute('tileFinish', finishAttr)
  tile.setFinish(finishes[keys[0]] ?? 'ivory')
  tile.setLayout(seed, Math.max(1, layout.cols))
  addSurfaceShade(geometry)
  const mesh = new T.InstancedMesh(geometry, tile.material, Math.max(1, cells.length))
  const m = new T.Matrix4()
  mesh.count = cells.length
  const step = geometry.userData.turnDeg
  const anchor = step ? wallAnchor(layout) : null
  cells.forEach((c, i) => {
    // Centred, straight band ends let each Quarter tile turn independently.
    const turns = c.turns ?? (anchor && c !== anchor ? Math.floor(hash2i(c.col - anchor.col, c.row - anchor.row, seed) * (360 / step)) : 0)
    m.makeRotationZ(step ? turns * step * Math.PI / 180 : 0)
    mesh.setMatrixAt(i, m.setPosition(originX + c.x / 1000, originY + c.y / 1000, 0))
  })
  mesh.instanceMatrix.needsUpdate = true
  mesh.castShadow = mesh.receiveShadow = true
  mesh.userData.cells = cells
  mesh.userData.finishAttr = finishAttr
  return mesh
}

/** The material always takes its finish from the per-tile attribute: switching the define would relink the shader. */
export function finishPerTile(tile: SeededTile) {
  const mat = tile.material as T.MeshStandardMaterial
  const defines = (mat.defines ??= {})
  if (!defines.TILE_FINISH_ATTRIBUTE) { defines.TILE_FINISH_ATTRIBUTE = 1; mat.needsUpdate = true }
}

/**
 * Views share the tile geometry, and the attribute lives on the geometry: a view that keeps rendering its field
 * (the close-up) puts its own attribute back before each frame. `finish`, when given, sets every tile to it.
 */
export function bindFinish(mesh: T.InstancedMesh, finish?: FinishId) {
  const attr = mesh.userData.finishAttr as T.InstancedBufferAttribute | undefined
  if (!attr) return
  if (finish) {
    const code = FINISH_CODE[finish], a = attr.array as Float32Array
    if (a[0] !== code) { a.fill(code); attr.needsUpdate = true }
  }
  if (mesh.geometry.getAttribute('tileFinish') !== attr) mesh.geometry.setAttribute('tileFinish', attr)
}

const shaded = new WeakSet<T.BufferGeometry>()

/**
 * Per-vertex `tileShade` attribute for the material: xy bends the normal at the top edge so the arris
 * reads slightly rounded, z is local concavity (blurred height minus height, -1 on crowns and ridges,
 * +1 in grooves and hollows; flat areas are 0 whatever their height), w is ambient occlusion. The relief's occlusion is a horizon estimate over a
 * height grid; the sides darken towards the back, where a neighbouring tile or the floor closes in.
 * Computed once per geometry.
 */
export function addSurfaceShade(geometry: T.BufferGeometry) {
  if (shaded.has(geometry)) return
  shaded.add(geometry)
  const pos = geometry.getAttribute('position'), nor = geometry.getAttribute('normal')
  if (!pos || !nor) return
  const n = pos.count
  const out = new Float32Array(n * 4)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, lo = Infinity, hi = -Infinity
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i) * 1000, y = pos.getY(i) * 1000
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y)
    if (nor.getZ(i) > 0.05) { const z = pos.getZ(i) * 1000; lo = Math.min(lo, z); hi = Math.max(hi, z) }
  }
  if (!(hi >= lo)) { lo = 0; hi = 0 }
  // Height grid (mm), 2 mm cells. Empty cells inside take their neighbours' height; outside the tile is the border.
  const g = 2, nx = Math.ceil((maxX - minX) / g) + 3, ny = Math.ceil((maxY - minY) / g) + 3
  const grid = new Float32Array(nx * ny).fill(NaN)
  const cell = (x: number, y: number) => Math.round((y - minY) / g + 1) * nx + Math.round((x - minX) / g + 1)
  for (let i = 0; i < n; i++) {
    if (nor.getZ(i) <= 0.05) continue
    const k = cell(pos.getX(i) * 1000, pos.getY(i) * 1000), z = pos.getZ(i) * 1000
    grid[k] = Number.isNaN(grid[k]) ? z : Math.max(grid[k], z)
  }
  for (let pass = 0; pass < 2; pass++) {
    const prev = grid.slice()
    for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i
      if (!Number.isNaN(prev[k])) continue
      let sum = 0, c = 0
      for (const d of [1, -1, nx, -nx]) if (!Number.isNaN(prev[k + d])) { sum += prev[k + d]; c++ }
      if (c >= 2) grid[k] = sum / c
    }
  }
  const at = (x: number, y: number) => {
    const i = Math.round((x - minX) / g + 1), j = Math.round((y - minY) / g + 1)
    if (i < 0 || j < 0 || i >= nx || j >= ny) return lo
    const v = grid[j * nx + i]
    return Number.isNaN(v) ? lo : v
  }
  const dirs = Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4 + 0.3), Math.sin((k * Math.PI) / 4 + 0.3)])
  const radii = [2.5, 5, 9, 16, 28]
  // Side vertices: where they meet the top edge, for the rounded arris.
  const sideTop = new Map<string, [number, number, number]>()
  const key = (x: number, y: number) => `${Math.round(x * 50)},${Math.round(y * 50)}`
  const span = Math.max(lo, 1e-3)
  for (let i = 0; i < n; i++) {
    const nz = nor.getZ(i), z = pos.getZ(i) * 1000
    if (Math.abs(nz) < 0.05 && z > 0) sideTop.set(key(pos.getX(i) * 1000, pos.getY(i) * 1000), [nor.getX(i), nor.getY(i), 0])
  }
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i) * 1000, y = pos.getY(i) * 1000, z = pos.getZ(i) * 1000, nz = nor.getZ(i)
    let ao = 1
    if (nz > 0.05) {
      let occ = 0
      for (const [dx, dy] of dirs) {
        let best = 0
        for (const r of radii) {
          const s = (at(x + dx * r, y + dy * r) - z) / r
          if (s > best) best = s
        }
        occ += best / Math.sqrt(1 + best * best)
      }
      ao = 1 - occ / dirs.length
      // Concavity: mean height on rings of 5, 10 and 18 mm against this point, 3 mm of difference = 1.
      let mean = 0, count = 0
      for (const [dx, dy] of dirs) for (const r of [5, 10, 18]) { mean += at(x + dx * r, y + dy * r); count++ }
      out[i * 4 + 2] = Math.max(-1, Math.min(1, (mean / count - z) / 3))
      const rim = sideTop.get(key(x, y))
      if (rim) { out[i * 4] = rim[0]; out[i * 4 + 1] = rim[1] }
    } else if (nz > -0.5) {
      // Sides: open at the face, closed in at the back.
      ao = 0.42 + 0.53 * Math.min(1, z / span) ** 0.7
    }
    out[i * 4 + 3] = ao
  }
  geometry.setAttribute('tileShade', new T.BufferAttribute(out, 4))
}

/** Clip tiles to the wall rectangle whose bottom-left corner is at (x0, y0). */
export function wallClip(widthM: number, heightM: number, x0 = 0, y0 = 0) {
  return [
    new T.Plane(new T.Vector3(1, 0, 0), -x0), new T.Plane(new T.Vector3(-1, 0, 0), x0 + widthM),
    new T.Plane(new T.Vector3(0, 1, 0), -y0), new T.Plane(new T.Vector3(0, -1, 0), y0 + heightM),
  ]
}

let studio: T.DataTexture | null = null

/**
 * A gentle studio as an image-based fill: neutral bright ceiling, a broad soft window in front of the wall,
 * a dimmer floor. Built once and shared; each renderer converts it to PMREM on first use.
 * Mean radiance is about 1, so `environmentIntensity` reads as the fill's strength.
 */
export function studioEnvironment() {
  if (studio) return studio
  const W = 64, H = 32, data = new Float32Array(W * H * 4)
  let total = 0
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const el = ((j + 0.5) / H - 0.5) * Math.PI, az = ((i + 0.5) / W - 0.5) * 2 * Math.PI
    const x = Math.cos(az) * Math.cos(el), y = Math.sin(el), z = Math.sin(az) * Math.cos(el)
    const up = Math.max(0, y), down = Math.max(0, -y)
    // Window: wide, soft, in front and above (+z, +y), slightly to the left like the key.
    const w = Math.max(0, 0.75 * z + 0.45 * y - 0.25 * x)
    let v = 0.62 + 0.5 * up - 0.38 * down + 1.1 * w ** 3
    v = Math.max(0.15, v)
    const k = (j * W + i) * 4
    // Neutral grey: the photo compositor relights from the photo, so the base render carries no tint.
    data[k] = data[k + 1] = data[k + 2] = v
    data[k + 3] = 1
    total += v * Math.cos(el)
  }
  const mean = total / (W * H * 2 / Math.PI)
  for (let k = 0; k < data.length; k += 4) { data[k] /= mean; data[k + 1] /= mean; data[k + 2] /= mean }
  studio = new T.DataTexture(data, W, H, T.RGBAFormat, T.FloatType)
  studio.mapping = T.EquirectangularReflectionMapping
  studio.colorSpace = T.LinearSRGBColorSpace
  studio.magFilter = studio.minFilter = T.LinearFilter
  studio.needsUpdate = true
  watchShared([studio])
  return studio
}

/** Shadow-casting key light plus soft image-based fill, aimed at `target`, sized to cover `span` metres. */
export function addLights(scene: T.Scene, l: { azimuthDeg: number; elevationDeg: number; color: T.ColorRepresentation; intensity: number; ambient: number; ambientColor?: T.ColorRepresentation; groundColor?: T.ColorRepresentation }, target: T.Vector3, span: number) {
  const key = new T.DirectionalLight(l.color, l.intensity * 3.2)
  key.position.copy(target).addScaledVector(lightDirection(l.azimuthDeg, l.elevationDeg), span * 2)
  key.target.position.copy(target)
  key.castShadow = true
  // A large soft source: a coarser map filtered wide gives a penumbra of a few millimetres on the relief.
  key.shadow.mapSize.set(1536, 1536)
  key.shadow.radius = 3
  // Some light always scatters into a shadow on this pale, fibrous surface.
  key.shadow.intensity = 0.88
  const c = key.shadow.camera
  c.left = c.bottom = -span * 0.75
  c.right = c.top = span * 0.75
  c.near = 0.05
  c.far = span * 5
  // Bias in shadow-map texels, so small scenes keep their contact shadows and large ones stay free of acne.
  const texel = (1.5 * span) / 1536
  key.shadow.bias = -0.0002
  key.shadow.normalBias = texel * 1.6
  // Fill: most of it from the studio image (directional, occluded by the relief), the rest a hemisphere in the
  // given sky colour over a neutral ground, unless a ground colour is passed (the close-up keeps a warm one).
  scene.environment = studioEnvironment()
  scene.environmentIntensity = (l.ambient * 1.6 * 0.7) / Math.PI
  scene.add(key, key.target, new T.HemisphereLight(l.ambientColor ?? '#f1ebe0', l.groundColor ?? '#d2d2d2', l.ambient * 1.6 * 0.3))
  return key
}

export const CLOSE_UP_LIGHT: LightSpec & { groundColor: string } = { azimuthDeg: 140, elevationDeg: 20, color: '#fffaf4', intensity: 1.05, ambient: 1.15, ambientColor: '#f3efe8', groundColor: '#d3ccc1' }
