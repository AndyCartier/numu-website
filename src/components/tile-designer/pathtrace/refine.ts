/**
 * Path-traced still for the tile close-up. Loaded on demand (dynamic import), never on first load.
 *
 * The live close-up keeps rendering while the visitor drags or changes anything. When the stage has been idle,
 * TileCloseUp starts a refiner: the tile's procedural surface (colour, stain, chips and the grain's normal detail)
 * is baked once per design into UV-space textures with the live material, the scene (tile, table, softbox key and
 * the studio's fill) is rebuilt for three-gpu-pathtracer on WebGPU, and samples accumulate in small batches, one
 * per animation frame, on a canvas over the live one. It cross-fades in once it is clean enough and stops after
 * MAX_SAMPLES or about GPU_BUDGET_MS of GPU time. Any change cancels it at once and shows the live frame again.
 *
 * Desktop only: phones and coarse pointers, software or low-end GPUs, devices without WebGPU, and devices too slow
 * for the timing probe are skipped (see gate.ts, which decides before this module is fetched).
 *
 * renderStill(opts) renders a path-traced still of a given size, straight on or in the close-up's pose, with the
 * wall label (VISUALISATION STUDY) stamped on it.
 */
import * as T from 'three'
import { WebGPURenderer } from 'three/webgpu'
import { WebGPUPathTracer } from 'three-gpu-pathtracer/webgpu'
import { GenerateMeshBVHWorker } from 'three-mesh-bvh/worker'
import type { FinishId, SizeSpec } from '@/lib/tile-designer/types'
import type { SeededTile } from '@/lib/tile-designer/look/material'
import { addSurfaceShade, getTileMaterial, studioEnvironment } from '../tileField'
import { drawWallLabel, type StampOptions } from '../stamp'
import { drawMark, loadMark } from '../watermark'
import { studioView, type StudioView } from '../TileCloseUp'
import { markSlow, refineSupported } from './gate'

/** Average samples per pixel before the still fades in, and where it stops. */
const SHOW_SAMPLES = 16
const MAX_SAMPLES = 128
/** GPU time a refinement may take before it stops where it is. */
const GPU_BUDGET_MS = 4000
/** Rendering time allowed to reach SHOW_SAMPLES before the device is judged too slow for this session. */
const PROBE_MS = 2500
const FADE_MS = 450
/** The softbox: a disc at this distance (in tile spans) and of this radius (in spans), aimed at the tile. */
const KEY_DISTANCE = 6
const KEY_RADIUS = 1.2
/**
 * Matching the live frame: the live fill is warmed as it bounces round the studio (material.ts, occlusion), and
 * its key leaves the chip crevices a little darker; the traced still takes the same warmth on its fill and the key
 * at this share, so the two frames' mean colour agrees (measured per finish, see the role 3 report).
 */
const FILL_TINT = [1.03, 1, 0.95] as const
const KEY_MATCH = 0.94

export type RefineJob = {
  geometry: T.BufferGeometry
  size: SizeSpec
  finish: FinishId
  seed: number
  view: StudioView
  /** CSS size of the stage and the live canvas's pixel ratio. */
  width: number
  height: number
  pixelRatio: number
  tile: SeededTile
  /** The live WebGL renderer, used to bake the surface. */
  bakeWith: T.WebGLRenderer
}

export type Refiner = { start(job: RefineJob): void; cancel(): void; dispose(): void }

type Dev = { __tdRefineLog?: (e: Record<string, unknown>) => void }
const dev = () => (process.env.NODE_ENV === 'development' ? (window as unknown as Dev) : ({} as Dev))
const log = (e: Record<string, unknown>) => dev().__tdRefineLog?.(e)

// ---------------------------------------------------------------------------------------------------------------
// Bake

type Baked = { albedo: T.DataTexture; normal: T.DataTexture; rect: T.Vector4; size: number; mean: T.Color }

/** Square bake rect over the tile's footprint (with a small margin), in clip space: clip = xy * (z, w) + (x, y). */
function bakeRect(geometry: T.BufferGeometry, size: number) {
  geometry.computeBoundingBox()
  const b = geometry.boundingBox as T.Box3
  const margin = (Math.max(b.max.x - b.min.x, b.max.y - b.min.y) * 4) / size
  const x0 = b.min.x - margin, y0 = b.min.y - margin
  const s = Math.max(b.max.x - b.min.x, b.max.y - b.min.y) + 2 * margin
  return new T.Vector4(-1 - (2 * x0) / s, -1 - (2 * y0) / s, 2 / s, 2 / s)
}

/** Grows the baked albedo a few texels past the outline, so edge texels never blend with the empty clear. */
function dilate(data: Uint8Array, n: number, passes: number) {
  const next = new Uint8Array(data)
  for (let k = 0; k < passes; k++) {
    next.set(data)
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4
      if (data[i + 3]) continue
      let r = 0, g = 0, b = 0, c = 0
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy
        if (xx < 0 || yy < 0 || xx >= n || yy >= n) continue
        const j = (yy * n + xx) * 4
        if (!data[j + 3]) continue
        r += data[j]; g += data[j + 1]; b += data[j + 2]; c++
      }
      if (c) { next[i] = r / c; next[i + 1] = g / c; next[i + 2] = b / c; next[i + 3] = 255 }
    }
    data.set(next)
  }
}

async function bake(gl: T.WebGLRenderer, tile: SeededTile, geometry: T.BufferGeometry, finish: FinishId, seed: number, size: number, footprintScale: number): Promise<Baked> {
  addSurfaceShade(geometry)
  const rect = bakeRect(geometry, size)
  const target = new T.WebGLRenderTarget(size, size, { type: T.UnsignedByteType, format: T.RGBAFormat, depthBuffer: true })
  const scene = new T.Scene()
  const mesh = new T.Mesh(geometry, tile.bakeMaterial)
  mesh.frustumCulled = false
  scene.add(mesh)
  const camera = new T.Camera()
  const out: Uint8Array[] = []
  const prev = { target: gl.getRenderTarget(), color: gl.getClearColor(new T.Color()), alpha: gl.getClearAlpha(), autoClear: gl.autoClear }
  tile.setFinish(finish)
  tile.setLayout(seed, 1)
  tile.measure(geometry)
  tile.setStudio(true)
  tile.setRise(1)
  try {
    for (const mode of [0, 1] as const) {
      tile.setBake(rect, mode, footprintScale)
      gl.setRenderTarget(target)
      // Albedo clears to empty (dilated after), the normal map to a flat normal.
      if (mode === 0) gl.setClearColor(0x000000, 0)
      else gl.setClearColor(new T.Color().setRGB(0.5, 0.5, 1, T.SRGBColorSpace), 1)
      gl.clear()
      gl.render(scene, camera)
      const buf = new Uint8Array(size * size * 4)
      gl.setRenderTarget(prev.target)
      await gl.readRenderTargetPixelsAsync(target, 0, 0, size, size, buf)
      out.push(buf)
    }
  } finally {
    tile.setStudio(false)
    gl.setRenderTarget(prev.target)
    gl.setClearColor(prev.color, prev.alpha)
    target.dispose()
  }
  const [albedo, normal] = out
  // The mean colour of the face, for the sides of the tile.
  let r = 0, g = 0, b = 0, c = 0
  for (let i = 0; i < albedo.length; i += 4 * 7) if (albedo[i + 3]) { r += albedo[i]; g += albedo[i + 1]; b += albedo[i + 2]; c++ }
  dilate(albedo, size, 3)
  const mean = new T.Color().setRGB(r / c / 255, g / c / 255, b / c / 255, T.SRGBColorSpace)
  const tex = (data: Uint8Array, colorSpace: string) => {
    const t = new T.DataTexture(data, size, size, T.RGBAFormat, T.UnsignedByteType)
    t.colorSpace = colorSpace as T.ColorSpace
    t.magFilter = T.LinearFilter
    t.minFilter = T.LinearMipmapLinearFilter
    t.generateMipmaps = true
    t.needsUpdate = true
    return t
  }
  return { albedo: tex(albedo, T.SRGBColorSpace), normal: tex(normal, T.NoColorSpace), rect, size, mean }
}

// ---------------------------------------------------------------------------------------------------------------
// Scene

/** The tile for the tracer: uv from the bake rect, a tangent along +x of each face, top and sides as two groups. */
function traceGeometry(src: T.BufferGeometry, rect: T.Vector4) {
  const pos = src.getAttribute('position'), nor = src.getAttribute('normal')
  const g = new T.BufferGeometry()
  g.setAttribute('position', pos.clone())
  g.setAttribute('normal', nor.clone())
  const n = pos.count
  const uv = new Float32Array(n * 2), tangent = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    uv[i * 2] = (pos.getX(i) * rect.z + rect.x + 1) / 2
    uv[i * 2 + 1] = (pos.getY(i) * rect.w + rect.y + 1) / 2
    const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i)
    let tx = 1 - nx * nx, ty = -nx * ny, tz = -nx * nz
    let l = Math.hypot(tx, ty, tz)
    if (l < 1e-4) { tx = -ny * nz; ty = 1 - ny * ny; tz = -nz * ny; l = Math.hypot(tx, ty, tz) || 1 }
    tangent.set([tx / l, ty / l, tz / l, 1], i * 4)
  }
  g.setAttribute('uv', new T.BufferAttribute(uv, 2))
  g.setAttribute('tangent', new T.BufferAttribute(tangent, 4))
  const index = src.index ? src.index.array : Uint32Array.from({ length: n }, (_, i) => i)
  const top: number[] = [], side: number[] = []
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t], b = index[t + 1], c = index[t + 2]
    const nz = (nor.getZ(a) + nor.getZ(b) + nor.getZ(c)) / 3
    ;(nz > 0.3 ? top : side).push(a, b, c)
  }
  const all = new Uint32Array(top.length + side.length)
  all.set(top)
  all.set(side, top.length)
  g.setIndex(new T.BufferAttribute(all, 1))
  g.addGroup(0, top.length, 0)
  g.addGroup(top.length, side.length, 1)
  return g
}

/** The table's paper as a texture: the live table's colour and its light pool (the contact shadow is traced). */
function tableTexture(view: StudioView) {
  const n = 512, half = 3
  const c = document.createElement('canvas')
  c.width = c.height = n
  const ctx = c.getContext('2d') as CanvasRenderingContext2D
  const img = ctx.createImageData(n, n)
  const base = new T.Color('#34312e')
  const px = view.keyXY[0] * view.span * 0.32, py = view.keyXY[1] * view.span * 0.32
  const col = new T.Color()
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n) * 2 * half - half, y = ((j + 0.5) / n) * 2 * half - half
    const d2 = (x - px) ** 2 + (y - py) ** 2
    const pool = Math.exp(-d2 / (view.span * view.span * 1.3))
    col.copy(base).multiplyScalar(0.22 + 0.95 * pool)
    const k = ((n - 1 - j) * n + i) * 4
    col.getRGB(col, T.SRGBColorSpace)
    img.data[k] = Math.round(Math.min(1, col.r) * 255); img.data[k + 1] = Math.round(Math.min(1, col.g) * 255); img.data[k + 2] = Math.round(Math.min(1, col.b) * 255); img.data[k + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  return t
}

/** The studio's fill as one environment: the live image-based fill plus the hemisphere light, both scaled. */
function fillEnvironment(view: StudioView) {
  const src = studioEnvironment()
  const { width: W, height: H, data } = src.image as { width: number; height: number; data: Float32Array }
  const out = new Float32Array(data.length)
  const sky = new T.Color(view.light.sky), ground = new T.Color(view.light.ground)
  for (let j = 0; j < H; j++) {
    const up = (j + 0.5) / H > 0.5
    const h = up ? sky : ground
    for (let i = 0; i < W; i++) {
      const k = (j * W + i) * 4
      out[k] = (data[k] * view.light.env + (h.r * view.light.hemi) / Math.PI) * FILL_TINT[0]
      out[k + 1] = (data[k + 1] * view.light.env + (h.g * view.light.hemi) / Math.PI) * FILL_TINT[1]
      out[k + 2] = (data[k + 2] * view.light.env + (h.b * view.light.hemi) / Math.PI) * FILL_TINT[2]
      out[k + 3] = 1
    }
  }
  const t = new T.DataTexture(out, W, H, T.RGBAFormat, T.FloatType)
  t.mapping = T.EquirectangularReflectionMapping
  t.colorSpace = T.LinearSRGBColorSpace
  t.magFilter = t.minFilter = T.LinearFilter
  t.needsUpdate = true
  return t
}

type Traced = { scene: T.Scene; camera: T.PerspectiveCamera; tile: T.Mesh; pivot: T.Group; key: T.RectAreaLight; dispose(): void }

function buildScene(geometry: T.BufferGeometry, baked: Baked, view: StudioView): Traced {
  const scene = new T.Scene()
  const pivot = new T.Group()
  scene.add(pivot)
  const g = traceGeometry(geometry, baked.rect)
  const face = new T.MeshStandardMaterial({ map: baked.albedo, normalMap: baked.normal, roughness: view.roughness, metalness: 0 })
  const sides = new T.MeshStandardMaterial({ color: baked.mean, roughness: view.roughness, metalness: 0 })
  const tile = new T.Mesh(g, [face, sides])
  pivot.add(tile)
  const tableTex = tableTexture(view)
  const table = new T.Mesh(new T.PlaneGeometry(6, 6), new T.MeshStandardMaterial({ map: tableTex, roughness: 1, metalness: 0 }))
  table.position.z = -0.0003
  pivot.add(table)
  // A disc softbox giving the live key's irradiance on the tile: radiance = irradiance / solid angle.
  const r = view.span * KEY_RADIUS
  const key = new T.RectAreaLight(view.light.color, keyRadiance(view), 2 * r, 2 * r)
  ;(key as T.RectAreaLight & { isCircular: boolean }).isCircular = true
  scene.add(key)
  const env = fillEnvironment(view)
  scene.environment = env
  scene.background = new T.Color('#0b0a09')
  const camera = view.camera.clone()
  const traced: Traced = {
    scene, camera, tile, pivot, key,
    dispose() {
      g.dispose(); face.dispose(); sides.dispose(); tableTex.dispose(); env.dispose()
      table.geometry.dispose(); (table.material as T.Material).dispose()
    },
  }
  pose(traced, view)
  return traced
}

/** The disc's radiance for the live key's irradiance on the tile: irradiance / solid angle. */
function keyRadiance(view: StudioView) {
  const d = view.span * KEY_DISTANCE, r = view.span * KEY_RADIUS
  return (view.light.key * KEY_MATCH) / ((Math.PI * r * r) / (d * d + r * r))
}

function pose(t: Traced, view: StudioView) {
  t.pivot.rotation.copy(view.pose)
  const d = view.span * KEY_DISTANCE
  t.key.position.copy(view.light.dir).multiplyScalar(d)
  t.key.lookAt(0, 0, 0)
  t.camera.copy(view.camera)
  t.scene.updateMatrixWorld(true)
}

// ---------------------------------------------------------------------------------------------------------------
// Tracer

type Engine = { renderer: WebGPURenderer; tracer: WebGPUPathTracer; canvas: HTMLCanvasElement }

async function createEngine(canvas: HTMLCanvasElement): Promise<Engine> {
  const renderer = new WebGPURenderer({ canvas, antialias: false, alpha: false, trackTimestamp: true } as ConstructorParameters<typeof WebGPURenderer>[0])
  await renderer.init()
  renderer.toneMapping = T.NeutralToneMapping
  renderer.outputColorSpace = T.SRGBColorSpace
  const tracer = new WebGPUPathTracer(renderer)
  tracer.setBVHWorker(GenerateMeshBVHWorker)
  // A matte, diffuse scene: a few bounces carry nearly all of the light.
  tracer.maxBounces = 4
  tracer.dynamicLowRes = false
  tracer.renderDelay = 0
  tracer.minSamples = 0
  tracer.fadeDuration = 0
  tracer.adaptiveFrameBudget = true
  tracer.targetFrameTime = 12
  tracer.filterGlossyFactor = 0.5
  return { renderer, tracer, canvas }
}

/** The sample-count readback in flight per tracer: the renderer is only torn down once it has settled, since WebGPU
 *  rejects a readback whose buffer is destroyed under it and three reports that as an uncaught error. */
const readbacks = new WeakMap<WebGPUPathTracer, Promise<unknown>>()
const readbackSettled = (tracer: WebGPUPathTracer) => (readbacks.get(tracer) ?? Promise.resolve()).catch(() => {})

/** Average samples per pixel, read back a few times a second (one readback in flight at a time). */
function sampleCounter(tracer: WebGPUPathTracer) {
  let avg = 0, next = 0, pending = false
  return {
    poll(now: number) {
      if (!pending && now >= next) {
        pending = true
        next = now + 250
        const r = tracer.getSampleCountsAsync().then(c => { avg = c.avg }).catch(() => {}).finally(() => { pending = false })
        readbacks.set(tracer, r)
      }
      return avg
    },
  }
}

const designKey = (j: Pick<RefineJob, 'geometry' | 'finish' | 'seed'>, size: number, scale: number) => `${j.geometry.uuid}|${j.finish}|${j.seed}|${size}|${scale.toFixed(3)}`

/** Bake size and footprint scale for a tile drawn `tilePx` device pixels across. */
function bakeSize(tilePx: number) {
  const size = tilePx > 900 ? 2048 : 1024
  return { size, scale: Math.max(0.25, size / Math.max(1, tilePx)) }
}

/** Starts and cancels refinement over the live canvas in `host`. */
export function createRefiner(host: HTMLElement): Refiner {
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;opacity:0'
  const live = host.querySelector('canvas')
  host.insertBefore(canvas, live ? live.nextSibling : host.firstChild)
  let engine: Promise<Engine> | null = null
  let baked: { key: string; value: Baked } | null = null
  // The traced scene and its setup on the engine. Setups run one at a time: a start waits for the last one to settle
  // before it reads or replaces the scene, so a pose-only restart never updates a scene the tracer has not taken yet.
  type Entry = { geometry: T.BufferGeometry; baked: Baked; value: Traced; ready: Promise<void>; failed: boolean }
  let traced: Entry | null = null
  let run = 0, frame = 0, shown = false, disposed = false
  const disposeBaked = (b: Baked) => { b.albedo.dispose(); b.normal.dispose() }
  /** Drops a settled scene (and its bake, once nothing else holds it). */
  const drop = (entry: Entry) => {
    if (traced === entry) traced = null
    entry.value.dispose()
    if (entry.baked !== baked?.value) disposeBaked(entry.baked)
  }

  const hide = () => {
    canvas.style.transition = 'none'
    canvas.style.opacity = '0'
    shown = false
  }
  const show = () => {
    if (shown) return
    shown = true
    canvas.style.transition = `opacity ${FADE_MS}ms ease`
    canvas.style.opacity = '1'
  }
  const stop = () => {
    run++
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    engine?.then(e => { e.tracer.pause = true }).catch(() => {})
  }

  async function start(job: RefineJob) {
    stop()
    // Development only: lets the headless checks call renderStill on the current design.
    if (process.env.NODE_ENV === 'development') Object.assign(window, { __tdRenderStill: (o: Partial<StillOptions>) => renderStill({ geometry: job.geometry, size: job.size, finish: job.finish, seed: job.seed, width: 1200, height: 900, ...o }) })
    const id = run
    const alive = () => id === run && !disposed
    try {
      if (!(await refineSupported(job.bakeWith)) || !alive()) return
      const t0 = performance.now()
      engine ??= createEngine(canvas)
      const e = await engine
      if (!alive()) return
      const W = Math.max(2, Math.round(job.width)), H = Math.max(2, Math.round(job.height))
      e.renderer.setPixelRatio(job.pixelRatio)
      e.renderer.setSize(W, H, false)
      // On dense screens, trace at about 1.3 samples per CSS pixel and let the display interpolate.
      e.tracer.renderScale = Math.min(1, 1.3 / job.pixelRatio)
      e.renderer.toneMappingExposure = job.view.exposure
      const { size, scale } = bakeSize(job.view.tilePx(W, H) * job.pixelRatio)
      const key = designKey(job, size, scale)
      if (baked?.key !== key) {
        const value = await bake(job.bakeWith, job.tile, job.geometry, job.finish, job.seed, size, scale)
        if (!alive()) { disposeBaked(value); return }
        const old = baked?.value
        baked = { key, value }
        if (old && traced?.baked !== old) disposeBaked(old)
      }
      const tBake = performance.now()
      if (traced) { await traced.ready.catch(() => {}); if (!alive()) return }
      if (traced?.failed) drop(traced)
      let entry = traced
      let rebuilt = false
      if (!entry || entry.geometry !== job.geometry || entry.baked !== baked.value) {
        if (entry) drop(entry)
        const value = buildScene(job.geometry, baked.value, job.view)
        const made: Entry = { geometry: job.geometry, baked: baked.value, value, ready: Promise.resolve(), failed: false }
        made.ready = Promise.resolve(e.tracer.setScene(value.scene, value.camera)).then(() => {}, err => { made.failed = true; throw err })
        traced = entry = made
        rebuilt = true
      }
      const mine = entry
      try { await mine.ready } catch (err) { if (traced === mine) drop(mine); throw err }
      if (!alive()) return
      e.tracer.maxSamples = MAX_SAMPLES
      if (!rebuilt) {
        // Same design, scene already with the tracer: only the pose, light and roughness may differ.
        pose(mine.value, job.view)
        mine.value.key.intensity = keyRadiance(job.view)
        e.tracer.updateCamera(); e.tracer.updateTransforms(); e.tracer.updateLights(); e.tracer.updateMaterials(); e.tracer.reset()
      }
      e.tracer.pause = false
      log({ stage: 'ready', bakeMs: Math.round(tBake - t0), sceneMs: Math.round(performance.now() - tBake), size })
      let gpu = 0, rendering = 0, last = performance.now()
      const samples = sampleCounter(e.tracer)
      const tick = () => {
        frame = 0
        if (!alive()) return
        const now = performance.now(), dt = now - last
        last = now
        try {
          e.tracer.renderSample()
        } catch (err) {
          // A failed frame: back to the live one, and set the scene up afresh next time.
          stop(); hide()
          if (traced === mine) drop(mine)
          log({ stage: 'error', message: String((err as Error)?.message ?? err) })
          return
        }
        const avg = samples.poll(now)
        if (!e.tracer.compiling) {
          rendering += dt
          gpu += e.tracer.frameTime > 0 ? e.tracer.frameTime : dt
        }
        if (avg >= SHOW_SAMPLES && !shown) { show(); log({ stage: 'shown', ms: Math.round(now - t0), samples: avg }) }
        // Too slow to reach a clean frame: keep the live one, and do not ask this device again this session.
        if (!shown && (rendering > PROBE_MS || gpu >= GPU_BUDGET_MS)) {
          markSlow()
          e.tracer.pause = true
          log({ stage: 'slow', samples: avg, ms: Math.round(performance.now() - t0) })
          return
        }
        if (avg >= MAX_SAMPLES || gpu >= GPU_BUDGET_MS) {
          e.tracer.pause = true
          log({ stage: 'done', ms: Math.round(performance.now() - t0), samples: avg, gpuMs: Math.round(gpu) })
          // Development only: hand the headless checks the traced frame (screenshots may miss a WebGPU layer).
          if (dev().__tdRefineLog) { e.tracer.renderSample(); log({ stage: 'still', url: canvas.toDataURL('image/png') }) }
          return
        }
        frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
    } catch (err) {
      log({ stage: 'error', message: String((err as Error)?.message ?? err) })
      // A late failure of an old job leaves a newer one alone.
      if (alive()) hide()
    }
  }

  return {
    start(job) {
      hide()
      void start(job)
    },
    cancel() {
      stop()
      hide()
    },
    dispose() {
      stop()
      disposed = true
      canvas.remove()
      // Final disposal waits for a scene setup still in flight.
      const t = traced, b = baked?.value
      traced = null; baked = null
      void (t ? t.ready.catch(() => {}) : Promise.resolve()).then(() => {
        t?.value.dispose()
        if (t && t.baked !== b) disposeBaked(t.baked)
        if (b) disposeBaked(b)
        engine?.then(async e => { await readbackSettled(e.tracer); e.tracer.dispose?.(); e.renderer.dispose() }).catch(() => {})
      })
    },
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Still

let stillGl: T.WebGLRenderer | null = null

export type StillOptions = {
  geometry: T.BufferGeometry
  size: SizeSpec
  finish: FinishId
  seed: number
  /** Output size in pixels. */
  width: number
  height: number
  /** 'closeUp': the close-up's pose and framing. 'front': straight on, the tile filling most of the frame. */
  pose?: 'closeUp' | 'front'
  samples?: number
  timeLimitMs?: number
  /** Wall label words; the still always carries VISUALISATION STUDY. */
  label?: Pick<StampOptions, 'name' | 'values' | 'code' | 'dir'>
}

/** Path-traced still of one tile. Rejects where WebGPU is missing. */
export async function renderStill(opts: StillOptions): Promise<HTMLCanvasElement> {
  if (!('gpu' in navigator)) throw new Error('WebGPU is not available')
  const W = Math.max(2, Math.round(opts.width)), H = Math.max(2, Math.round(opts.height))
  const tile = await getTileMaterial()
  stillGl ??= new T.WebGLRenderer({ antialias: false })
  const view = studioView(opts.geometry, opts.size, opts.finish, W, H, [0, 0], null, opts.pose === 'front' ? 'front' : 'closeUp')
  const { size, scale } = bakeSize(view.tilePx(W, H))
  const baked = await bake(stillGl, tile, opts.geometry, opts.finish, opts.seed, size, scale)
  const work = document.createElement('canvas')
  work.width = W
  work.height = H
  const e = await createEngine(work)
  const traced = buildScene(opts.geometry, baked, view)
  try {
    e.renderer.setPixelRatio(1)
    e.renderer.setSize(W, H, false)
    e.renderer.toneMappingExposure = view.exposure
    e.tracer.adaptiveFrameBudget = true
    e.tracer.targetFrameTime = 12
    e.tracer.maxSamples = opts.samples ?? MAX_SAMPLES
    await e.tracer.setScene(traced.scene, traced.camera)
    const limit = performance.now() + (opts.timeLimitMs ?? 20000)
    const samples = sampleCounter(e.tracer)
    await new Promise<void>(resolve => {
      const tick = () => {
        e.tracer.renderSample()
        if (samples.poll(performance.now()) >= (opts.samples ?? MAX_SAMPLES) || performance.now() > limit) resolve()
        else requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    // Draw the last presented frame onto a 2D canvas, and stamp the wall label.
    const out = document.createElement('canvas')
    out.width = W
    out.height = H
    const ctx = out.getContext('2d') as CanvasRenderingContext2D
    e.tracer.renderSample()
    ctx.drawImage(work, 0, 0)
    const clear = drawWallLabel(ctx, W, H, opts.label ?? {})
    await loadMark()
    drawMark(out, { inset: clear.inset, clear, dir: opts.label?.dir })
    return out
  } finally {
    await readbackSettled(e.tracer)
    traced.dispose()
    baked.albedo.dispose(); baked.normal.dispose()
    e.tracer.dispose?.()
    e.renderer.dispose()
  }
}
