'use client'

/**
 * One tile close up, as a product photograph on a dark table. Drag to tilt. Rooms are photographs and use PlateView instead.
 *
 * Imperative handle (ref):
 *   snapshot(): Promise<string | null>
 *     Draws now and returns a stamped JPEG data URL of the stage.
 *   setIntro(state: { rise: number; azimuthDeg: number; elevationDeg: number; light?: number } | null): void
 *     For the opening sequence. rise: 0 lays the relief flat on the base face of the tile, 1 is the full relief.
 *     Only the relief above that face is scaled: the slab's thickness, its sides and its rounded edges never change.
 *     azimuthDeg / elevationDeg: the key light in the tile's own frame, azimuth from the tile's right edge (+x)
 *     turning towards its top edge (90), so 180 lights from the left; elevation in degrees above the tile's face
 *     (2 to 10 is a raking light; the resting light is azimuth 155, elevation 30). light (optional, 0..1, default 1):
 *     overall level, the key scaled by 0.55 + 0.45 light and the fill by 0.06 + 0.94 light (light 0 is a dark field). Values are clamped
 *     (rise and light 0..1, elevation 1..89). Each call schedules one frame (several calls in a frame draw once);
 *     a frame is one render of the persistent scene, and the shadow map is rendered again in every frame, so
 *     shadows follow the light and the rising relief. null returns to the resting light and full relief.
 *     It may be called before the material has loaded: the first frame then already shows that state, so call
 *     setIntro({ rise: 0, ... }) on mount to open on a flat tile, and start animating on onFirstFrame.
 * Props: geometry, size, finish, seed, className, and
 *   onFirstFrame?: () => void
 *     Called once per mount, on the animation frame after the first real frame (material loaded, geometry present)
 *     has been drawn.
 *   onNoRenderer?: () => void
 *     Called once if the WebGL renderer cannot be created (the stage then shows its no-3D line).
 *   refine?: boolean (default true)
 *     On desktop, after REFINE_IDLE_MS with no change, a path-traced still of the same view (pathtrace/refine.ts,
 *     loaded on demand) refines over the live frame and cross-fades in. Any change, drag, resize or setIntro call
 *     cancels it at once; it never runs while an intro state is set. Phones, coarse pointers, devices without
 *     WebGPU and slow or software GPUs keep the live frame only.
 * Dragging still tilts the tile during the intro; the light stays fixed to the table.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import * as T from 'three'
import type { FinishId, SizeSpec, WallLayout } from '@/lib/tile-designer/types'
import { VISUALISATION_TAG } from '@/lib/tile-designer/types'
import { MOULD } from '@/lib/tile-designer/limits'
import { CLOSE_UP_LIGHT, addLights, bindFinish, buildField, getTileMaterial, lightDirection, releaseRenderer, trackRenderer, wallClip } from './tileField'
import type { SeededTile } from '@/lib/tile-designer/look/material'
import { createHandLight, faceAt } from './moments/handLight'
import { stampCanvas } from './stamp'
import { loadMark } from './watermark'
import { refineCandidate, refineSupported } from './pathtrace/gate'
import { createFinishGrowth } from './moments/finishGrowth'

export type IntroState = { rise: number; azimuthDeg: number; elevationDeg: number; light?: number }
/** Angles of the tile in radians, key light in degrees, focus relative to the tile centre. */
export type StagePose = {
  pitch: number; yaw: number; roll: number
  zoom: number; focusX: number; focusY: number
  azimuthDeg: number; elevationDeg: number
}
export type SnapshotHandle = {
  snapshot(): Promise<string | null>
  setIntro(state: IntroState | null): void
  setPose(pose: StagePose | null): void
  resetTilt(): void
}
export type CloseUpHandle = SnapshotHandle
type Props = { geometry: T.BufferGeometry | null; size: SizeSpec; finish: FinishId; seed: number; className?: string; onFirstFrame?: () => void; onNoRenderer?: () => void; refine?: boolean; handLight?: boolean }
type RefineModule = typeof import('./pathtrace/refine')
/** Idle time after the last change before the path-traced still starts. */
const REFINE_IDLE_MS = 600
/** After the first frame, past the opening. */
const WARM_AFTER_MS = 2500

const TileCloseUp = forwardRef<SnapshotHandle, Props>(function TileCloseUp(props, ref) {
  const host = useRef<HTMLDivElement>(null)
  const s = useRef<{ stage?: Stage; frame: number; tilt: [number, number]; intro: IntroState | null; pose: StagePose | null; fired: boolean; hand?: ReturnType<typeof createHandLight> }>({ frame: 0, tilt: [0, 0], intro: null, pose: null, fired: false })
  const latest = useRef(props)
  latest.current = props
  const api = useRef<SnapshotHandle>({
    async snapshot() {
      const st = s.current.stage
      if (!st) return null
      s.current.hand?.mute(true)
      await loadMark()
      st.growth.cut()
      st.draw()
      const picture = stampCanvas(st.renderer.domElement)
      s.current.hand?.mute(false)
      return picture
    },
    resetTilt() {
      const cur = s.current
      if (cur.frame || !cur.tilt.some(Boolean)) return
      const [x, y] = cur.tilt
      const start = performance.now()
      const motion = matchMedia('(prefers-reduced-motion: reduce)')
      const settle = (now: number) => {
        const weight = motion.matches ? 0 : Math.max(0, 1 - (now - start) / 320) ** 3
        cur.tilt = [x * weight, y * weight]
        cur.stage?.schedule()
        cur.frame = weight ? requestAnimationFrame(settle) : 0
      }
      settle(start)
    },
    setPose(pose) {
      s.current.pose = pose
      s.current.stage?.schedule()
    },
    setIntro(state) {
      s.current.intro = state ? {
        rise: Math.min(1, Math.max(0, Number.isFinite(state.rise) ? state.rise : 1)),
        azimuthDeg: Number.isFinite(state.azimuthDeg) ? state.azimuthDeg : STUDIO_LIGHT.azimuthDeg,
        elevationDeg: Math.min(89, Math.max(1, Number.isFinite(state.elevationDeg) ? state.elevationDeg : STUDIO_LIGHT.elevationDeg)),
        light: Math.min(1, Math.max(0, typeof state.light === 'number' && Number.isFinite(state.light) ? state.light : 1)),
      } : null
      s.current.stage?.schedule()
    },
  }).current
  useImperativeHandle(ref, () => api, [api])

  // The light follows the hand (moments/handLight.ts) while the page says so.
  useEffect(() => { s.current.hand?.enable(!!props.handLight) }, [props.handLight])

  useEffect(() => {
    const el = host.current
    if (!el) return
    const cur = s.current
    // Development only: lets the headless checks drive the intro without the page's ref.
    if (process.env.NODE_ENV === 'development') Object.assign(el, { __closeUp: api })
    let renderer: T.WebGLRenderer
    try { renderer = new T.WebGLRenderer({ antialias: true }) } catch { el.dataset.failed = '1'; latest.current.onNoRenderer?.(); return }
    trackRenderer(renderer)
    renderer.setPixelRatio(Math.min(1.75, window.devicePixelRatio || 1))
    prepareRenderer(renderer)
    renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;touch-action:none'
    el.prepend(renderer.domElement)
    let alive = true
    let refiner: ReturnType<RefineModule['createRefiner']> | null = null
    let idle = 0, armed = 0, warming = 0
    // Every frame cancels the still and, when the stage is at rest, arms it again.
    const arm = () => {
      refiner?.cancel()
      window.clearTimeout(idle)
      const token = ++armed
      // The gate (no renderer code) decides before the renderer chunk is fetched, and again after each wait.
      const still = () => alive && token === armed && !cur.intro && !cur.pose && latest.current.refine !== false && refineCandidate()
      if (!still()) return
      idle = window.setTimeout(async () => {
        try {
          if (!still() || !(await refineSupported(renderer)) || !still()) return
          const m = await import('./pathtrace/refine')
          if (!still()) return
          const job = stage.job()
          if (!job) return
          refiner ??= m.createRefiner(el)
          refiner.start(job)
        } catch { /* the live frame stays */ }
      }, REFINE_IDLE_MS)
    }
    const stage = createStage(renderer, () => {
      const p = latest.current
      return { geometry: p.geometry, size: p.size, finish: p.finish, seed: p.seed, tilt: cur.tilt, intro: cur.intro, pose: cur.pose && cur.hand && !cur.intro ? cur.hand.apply(cur.pose) : cur.pose, width: el.clientWidth, height: el.clientHeight }
    }, () => {
      if (cur.fired) return
      cur.fired = true
      requestAnimationFrame(() => { if (alive) latest.current.onFirstFrame?.() })
      // The spreading finish's shader is made ready after the opening, in idle time.
      warming = window.setTimeout(() => {
        const warm = () => { if (alive) stage.warmGrowth() }
        if (window.requestIdleCallback) window.requestIdleCallback(warm, { timeout: 2000 }); else warm()
      }, WARM_AFTER_MS)
    }, arm)
    cur.stage = stage
    cur.hand = createHandLight(renderer.domElement, stage.faceAt, stage.schedule)
    cur.hand.enable(!!latest.current.handLight)
    getTileMaterial().then(t => { if (alive) { stage.setTile(t); stage.draw() } }).catch(() => { el.dataset.failed = '1' })
    // Resizing clears the canvas, so the new frame is drawn at once rather than on the next animation frame.
    const ro = new ResizeObserver(() => stage.draw())
    ro.observe(el)
    let down: { x: number; y: number; tilt: [number, number] } | null = null
    const c = renderer.domElement
    let pointer = -1
    const onDown = (e: PointerEvent) => {
      if (down) return
      cancelAnimationFrame(cur.frame)
      cur.frame = 0
      refiner?.cancel(); window.clearTimeout(idle); armed++
      down = { x: e.clientX, y: e.clientY, tilt: [...cur.tilt] as [number, number] }
      pointer = e.pointerId
      try { c.setPointerCapture(e.pointerId) } catch { /* the pointer is already gone */ }
    }
    const onMove = (e: PointerEvent) => {
      if (!down || e.pointerId !== pointer) return
      const dx = (e.clientX - down.x) / el.clientWidth, dy = (e.clientY - down.y) / el.clientHeight
      cur.tilt = [Math.max(-0.45, Math.min(0.45, down.tilt[0] + dy * 1.2)), Math.max(-0.6, Math.min(0.6, down.tilt[1] + dx * 1.6))]
      stage.schedule()
    }
    // The drag ends however the pointer goes: lifted, cancelled by a system gesture, or capture lost.
    const onUp = (e: PointerEvent) => { if (down && e.pointerId === pointer) { down = null; pointer = -1; arm() } }
    const ends = ['pointerup', 'pointercancel', 'lostpointercapture'] as const
    c.addEventListener('pointerdown', onDown); c.addEventListener('pointermove', onMove)
    for (const t of ends) c.addEventListener(t, onUp)
    return () => {
      cancelAnimationFrame(cur.frame)
      alive = false; ro.disconnect()
      window.clearTimeout(idle); window.clearTimeout(warming); refiner?.dispose(); refiner = null
      c.removeEventListener('pointerdown', onDown); c.removeEventListener('pointermove', onMove)
      for (const t of ends) c.removeEventListener(t, onUp)
      cur.hand?.dispose(); cur.hand = undefined
      stage.dispose()
      releaseRenderer(renderer); c.remove(); cur.stage = undefined; cur.fired = false
    }
  }, [api])

  // A finish picked on the tile in view spreads over it (moments/finishGrowth.ts). Any other change is drawn at once.
  const drawn = useRef(props)
  useEffect(() => {
    const was = drawn.current, now = latest.current, { stage, fired } = s.current
    drawn.current = now
    if (!stage) return
    const only = fired && was.finish !== now.finish && was.geometry === now.geometry && was.size === now.size && was.seed === now.seed
    if (only && !host.current?.closest('[inert]') && stage.growth.pick(was.finish, now.finish)) { stage.schedule(); return }
    stage.growth.cut()
    stage.draw()
  }, [props.geometry, props.size, props.finish, props.seed])

  return (
    <div ref={host} className={props.className} style={{ position: 'absolute', inset: 0 }}>
      <span className="td-tag" aria-hidden="true">{VISUALISATION_TAG}</span>
    </div>
  )
})
export default TileCloseUp

/** Resting pose of the tile on the table: seen from a little above and turned a few degrees. */
const REST = new T.Euler(-0.58, 0, 0.09)
/**
 * Studio light for the close-up, in the tile's own frame (azimuth from the tile's +x, elevation above its face).
 * One large key raking from the upper left does the modelling; the fill is low, so one flank of a groove is lit
 * and the other falls into a soft shadow, as under a photographer's softbox.
 */
const STUDIO_LIGHT = { azimuthDeg: 155, elevationDeg: 30, color: '#fff8ef', intensity: 1.6, ambient: 0.62, ambientColor: '#f6eee2', groundColor: '#c9bfb0' }
const STUDIO_EXPOSURE = 0.94

const l0 = (intro: IntroState | null) => intro ?? STUDIO_LIGHT
/**
 * Share of the stage's short side taken by the resting tile's bounding box: landscape stages, and portrait (phone)
 * stages. The visible tile is a little smaller than its box (about 0.93), so these give about 64 % and 70 %.
 */
const HERO_FILL = 0.69
const HERO_FILL_PHONE = 0.75
const STUDIO_ROUGHNESS: Record<FinishId, number> = { ivory: 0.92, rust: 0.72, dark: 0.8 }
/** Fill per finish: Orange's busy growth needs deeper flank shadows for the relief to read through it. */
const STUDIO_FILL: Record<FinishId, number> = { ivory: 1, rust: 0.72, dark: 0.92 }
/** White sits a little lower, so its lit side stays out of the tone curve's shoulder and gentle domes keep their gradient. */
const STUDIO_EXPOSURE_FINISH: Record<FinishId, number> = { ivory: 0.92, rust: 1, dark: 1 }
/** Softbox falloff across the tile (per tile span): the side nearest the light is brighter, so a gentle dome reads. */
const KEY_FALLOFF = 0.9
const FOV = 30

/** Camera distance at which the tile, in its resting pose, spans `fill` of the stage's short side. */
function frameDistance(geometry: T.BufferGeometry, aspect: number, fill: number, rest: T.Euler = REST) {
  geometry.computeBoundingBox()
  const b = geometry.boundingBox as T.Box3
  const m = new T.Matrix4().makeRotationFromEuler(rest)
  const corners: T.Vector3[] = []
  for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) corners.push(new T.Vector3(x, y, z).applyMatrix4(m))
  const t = Math.tan((FOV * Math.PI) / 360)
  const share = (d: number) => {
    let lo = Infinity, hi = -Infinity
    for (const c of corners) {
      const v = aspect >= 1 ? c.y / ((d - c.z) * t) : c.x / ((d - c.z) * t * aspect)
      lo = Math.min(lo, v); hi = Math.max(hi, v)
    }
    return (hi - lo) / 2
  }
  let near = 0.05, far = 50
  for (let i = 0; i < 40; i++) { const d = (near + far) / 2; if (share(d) > fill) near = d; else far = d }
  return (near + far) / 2
}

/**
 * The close-up's camera, tile pose and light for a stage of w x h, in world space: one source for the live frame
 * and the path-traced still. 'front' is straight on, the tile filling most of the frame, under the same light.
 */
export type StudioView = {
  camera: T.PerspectiveCamera
  pose: T.Euler
  span: number
  keyXY: [number, number]
  exposure: number
  roughness: number
  light: { dir: T.Vector3; color: T.Color; key: number; sky: T.Color; ground: T.Color; hemi: number; env: number }
  /** The tile's extent on a stage of w x h CSS pixels, in those pixels. */
  tilePx(w: number, h: number): number
}
export function studioView(geometry: T.BufferGeometry, size: SizeSpec, finish: FinishId, w: number, h: number, tilt: [number, number], intro: IntroState | null, kind: 'closeUp' | 'front' = 'closeUp', distance?: number): StudioView {
  const front = kind === 'front'
  const rest = front ? new T.Euler(0, 0, 0) : REST
  const span = Math.max(size.widthMm, size.outline === 'hexagon' ? size.widthMm * 1.16 : size.heightMm) / 1000
  const camera = new T.PerspectiveCamera(FOV, w / h, 0.01, 20)
  camera.position.set(0, 0, distance ?? frameDistance(geometry, w / h, front ? 0.86 : w >= h ? HERO_FILL : HERO_FILL_PHONE, rest))
  camera.lookAt(0, 0, 0)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  const pose = new T.Euler(rest.x + tilt[0], rest.y + tilt[1], rest.z)
  const l = l0(intro)
  const L = intro?.light ?? 1
  const fill = (0.06 + 0.94 * L) * STUDIO_FILL[finish]
  const a = (l.azimuthDeg * Math.PI) / 180
  return {
    camera, pose, span,
    keyXY: [Math.cos(a), Math.sin(a)],
    exposure: STUDIO_EXPOSURE * STUDIO_EXPOSURE_FINISH[finish],
    roughness: STUDIO_ROUGHNESS[finish],
    light: {
      dir: lightDirection(l.azimuthDeg, l.elevationDeg).applyEuler(rest),
      color: new T.Color(STUDIO_LIGHT.color),
      key: STUDIO_LIGHT.intensity * 3.2 * (0.55 + 0.45 * L),
      sky: new T.Color(STUDIO_LIGHT.ambientColor), ground: new T.Color(STUDIO_LIGHT.groundColor),
      hemi: STUDIO_LIGHT.ambient * 1.6 * 0.3 * fill,
      env: ((STUDIO_LIGHT.ambient * 1.6 * 0.7) / Math.PI) * fill,
    },
    tilePx(pw, ph) {
      geometry.computeBoundingBox()
      const b = geometry.boundingBox as T.Box3
      const m = new T.Matrix4().makeRotationFromEuler(pose)
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
      const v = new T.Vector3()
      for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
        v.set(x, y, z).applyMatrix4(m).project(camera)
        x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y)
      }
      return Math.max(((x1 - x0) / 2) * pw, ((y1 - y0) / 2) * ph)
    },
  }
}

/**
 * The table under the close-up: dark warm paper with a faint tooth, lit as a softbox lights a table (brightest
 * near the tile on the light's side, falling away to the dark of the room), and a contact shadow where the tile
 * sits: a tight dark line at the foot of its sides and a soft spread that leans away from the light.
 */
function tableMaterial() {
  const u = {
    uHalf: { value: new T.Vector2(0.15, 0.15) }, uCorner: { value: 0.004 }, uHex: { value: 0 },
    uKey: { value: new T.Vector2(-0.9, 0.4) }, uSpan: { value: 0.3 },
  }
  const material = new T.MeshStandardMaterial({ color: '#34312e', roughness: 1, metalness: 0 })
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, u)
    shader.vertexShader = 'varying vec2 gP;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  gP = position.xy;')
    shader.fragmentShader = `
varying vec2 gP;
uniform vec2 uHalf, uKey;
uniform float uCorner, uHex, uSpan;
float gHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float gNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(gHash(i), gHash(i+vec2(1,0)), f.x), mix(gHash(i+vec2(0,1)), gHash(i+vec2(1,1)), f.x), f.y)*2.-1.;
}
float tileSd(vec2 p) {
  if (uHex > .5) {
    // Flat-top, as geometry.ts builds it (flats at top and bottom, apothem uHalf.y), corners rounded to uCorner.
    const vec3 k = vec3(-.8660254, .5, .5773503);
    float a = uHalf.y - uCorner;
    p = abs(p);
    p -= 2.*min(dot(k.xy, p), 0.)*k.xy;
    p -= vec2(clamp(p.x, -k.z*a, k.z*a), a);
    return length(p)*sign(p.y) - uCorner;
  }
  vec2 q = abs(p) - uHalf + uCorner;
  return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - uCorner;
}
` + shader.fragmentShader
      .replace('#include <map_fragment>', `
  // Paper tooth at three scales; the finest fades before it is smaller than a pixel.
  float fine = gNoise(gP*900.)*(1.-smoothstep(.3,.9,length(fwidth(gP*900.))));
  float tooth = gNoise(gP*7.)*.55 + gNoise(gP*41.)*.3 + fine*.15;
  vec2 dpool = gP - uKey*uSpan*.32;
  float pool = exp(-dot(dpool, dpool)/(uSpan*uSpan*1.3));
  diffuseColor.rgb *= (.22 + .95*pool) * (1. + .07*tooth);
`)
      .replace('#include <aomap_fragment>', `
  float sd = max(tileSd(gP), 0.);
  float sdAway = max(tileSd(gP + uKey*.006), 0.);
  float line = exp(-sd/.0011);
  float spread = exp(-sdAway/(.012 + .02*uSpan));
  reflectedLight.indirectDiffuse *= (1.-.9*line)*(1.-.6*spread);
  reflectedLight.directDiffuse *= 1.-.75*line;
`)
  }
  return {
    material,
    fit(size: SizeSpec, l: { azimuthDeg: number }) {
      const hex = size.outline === 'hexagon'
      const wMm = hex ? (size.widthMm * 2) / Math.sqrt(3) : size.widthMm, hMm = hex ? size.widthMm : size.heightMm
      u.uHalf.value.set(wMm / 2000, hMm / 2000)
      u.uHex.value = hex ? 1 : 0
      u.uCorner.value = MOULD.edgeRadiusMm / 1000
      u.uSpan.value = Math.max(wMm, hMm) / 1000
      const a = (l.azimuthDeg * Math.PI) / 180
      u.uKey.value.set(Math.cos(a), Math.sin(a))
    },
  }
}

/**
 * Renderer settings shared by the close-up and the flat wall. Neutral tone mapping keeps the hues of the
 * finishes as set (ACES pushed the rust toward grey-orange and AgX washed the whole tile flat).
 */
export function prepareRenderer(renderer: T.WebGLRenderer) {
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.toneMapping = T.NeutralToneMapping
  renderer.toneMappingExposure = 0.9
  renderer.localClippingEnabled = true
}

type StageInput = { paper?: boolean; geometry: T.BufferGeometry | null; size: SizeSpec; finish: FinishId; seed: number; tilt: [number, number]; intro: IntroState | null; pose: StagePose | null; width: number; height: number }
type Stage = { growth: ReturnType<typeof createFinishGrowth>; warmGrowth(): void; renderer: T.WebGLRenderer; setTile(t: SeededTile): void; draw(): void; schedule(): void; job(): import('./pathtrace/refine').RefineJob | null; dispose(): void }

/** With the point of the tile's face under a point of the screen, for the light that follows the hand. */
type LitStage = Stage & { faceAt(x: number, y: number): [number, number] | null }

/**
 * The close-up's persistent scene: table, tile and lights are built once. A frame only updates the tile's pose,
 * the relief rise, the key's direction and its shadow, and renders. The tile mesh is rebuilt when the geometry
 * changes, the lights' shadow frustum when the tile size does.
 */
function createStage(renderer: T.WebGLRenderer, read: () => StageInput, onFirst: () => void, onDrawn: () => void): LitStage {
  const scene = new T.Scene()
  const dark = new T.Color('#0b0a09'), white = new T.Color('#ffffff')
  let paper: T.ShadowMaterial | undefined
  const pivot = new T.Group()
  scene.add(pivot)
  // Charcoal paper: the tile is shown as a product shot on a dark sheet, to sit in the page's viewing room.
  const groundGeometry = new T.PlaneGeometry(6, 6)
  const ground_ = tableMaterial()
  const groundMaterial = ground_.material
  const ground = new T.Mesh<T.PlaneGeometry, T.Material>(groundGeometry, groundMaterial)
  ground.position.z = -0.0003
  ground.receiveShadow = true
  pivot.add(ground)
  const cam = new T.PerspectiveCamera(FOV, 1, 0.01, 20)
  let tile: SeededTile | null = null
  let field: T.InstancedMesh | null = null, fieldGeometry: T.BufferGeometry | null = null
  let key: T.DirectionalLight | null = null, lightSpan = 0
  let hemi: T.HemisphereLight | null = null, base = { key: 0, hemi: 0, env: 0 }
  let frame = 0
  let fitKey = '', fitDistance = 1
  const dir = new T.Vector3()
  const orientation = new T.Euler()
  const growth = createFinishGrowth(finish => ({
    hemi: base.hemi * STUDIO_FILL[finish], env: base.env * STUDIO_FILL[finish],
    exposure: STUDIO_EXPOSURE * STUDIO_EXPOSURE_FINISH[finish], roughness: STUDIO_ROUGHNESS[finish],
  }))
  const subject = () => field && tile ? { renderer, scene, camera: cam, tile, field, ground, hemi } : null

  const placeLights = (span: number) => {
    if (key && Math.abs(span - lightSpan) < 1e-6) return key
    if (key) {
      scene.remove(key, key.target, ...scene.children.filter(o => (o as T.HemisphereLight).isHemisphereLight))
      key.dispose()
    }
    key = addLights(scene, STUDIO_LIGHT, new T.Vector3(), span * 2)
    key.shadow.intensity = 0.96
    hemi = scene.children.find(o => (o as T.HemisphereLight).isHemisphereLight) as T.HemisphereLight | undefined ?? null
    base = { key: key.intensity, hemi: hemi?.intensity ?? 0, env: scene.environmentIntensity }
    lightSpan = span
    return key
  }

  const draw = () => {
    if (frame) { cancelAnimationFrame(frame); frame = 0 }
    const p = read()
    if (!tile || !p.geometry || p.width < 2 || p.height < 2) return
    const w = p.width, h = p.height
    const size = renderer.getSize(new T.Vector2())
    if (size.x !== w || size.y !== h) renderer.setSize(w, h, false)
    // The material is shared with the wall views, which change its finish, layout and clipping: set them each frame.
    const mat = tile.material as T.MeshStandardMaterial
    mat.clippingPlanes = []
    if (!field || fieldGeometry !== p.geometry) {
      if (field) { pivot.remove(field); field.dispose() }
      const one: WallLayout = { wallWidthMm: 0, wallHeightMm: 0, cols: 1, rows: 1, cells: [{ col: 0, row: 0, x: 0, y: 0 }] }
      field = buildField(p.geometry, tile, one, { '0,0': p.finish }, p.seed)
      field.customDepthMaterial = tile.depthMaterial
      fieldGeometry = p.geometry
      pivot.add(field)
    }
    bindFinish(field, p.finish)
    tile.setFinish(p.finish)
    tile.setLayout(p.seed, 1)
    tile.measure(p.geometry)
    const pose = p.pose
    if (pose) orientation.set(pose.pitch, pose.yaw, pose.roll)
    else orientation.copy(REST)
    pivot.rotation.set(orientation.x + p.tilt[0], orientation.y + p.tilt[1], orientation.z)
    const hex = p.size.outline === 'hexagon'
    const span = Math.max(p.size.widthMm, hex ? p.size.widthMm * 1.16 : p.size.heightMm) / 1000
    cam.aspect = w / h
    cam.zoom = pose?.zoom ?? 1
    if (pose) {
      // Track a point on the face even when dragged. Use the same framing on each
      // relief change, with space for both axes of a rectangular or hexagonal tile.
      const width = p.size.widthMm / 1000 * (hex ? 2 / Math.sqrt(3) : 1)
      const height = (hex ? p.size.widthMm : p.size.heightMm) / 1000
      const extent = Math.max(width / cam.aspect, height)
      cam.position.set(width * pose.focusX, height * pose.focusY, 0.018).applyEuler(pivot.rotation)
      cam.position.z += extent / (2 * Math.tan(FOV * Math.PI / 360))
      cam.rotation.set(0, 0, 0)
    } else {
      const fitId = `${w}x${h}|${p.geometry.uuid}`
      if (fitId !== fitKey) { fitKey = fitId; fitDistance = frameDistance(p.geometry, w / h, w >= h ? HERO_FILL : HERO_FILL_PHONE) }
      cam.position.set(0, 0, fitDistance)
      cam.lookAt(0, 0, 0)
    }
    cam.updateProjectionMatrix()
    const l = p.intro ?? pose ?? STUDIO_LIGHT
    scene.background = p.paper ? white : dark
    ground.material = p.paper ? (paper ??= new T.ShadowMaterial({ opacity: 0.18 })) : groundMaterial
    ground_.fit(p.size, l)
    const azimuth = l.azimuthDeg * Math.PI / 180
    tile.setKeyFalloff(Math.cos(azimuth), Math.sin(azimuth), KEY_FALLOFF / span)
    const k = placeLights(span)
    k.position.copy(dir.copy(lightDirection(l.azimuthDeg, l.elevationDeg)).applyEuler(orientation)).multiplyScalar(span * 4)
    const L = p.intro?.light ?? 1
    k.intensity = base.key * (0.55 + 0.45 * L)
    const fill = (0.06 + 0.94 * L) * STUDIO_FILL[p.finish]
    if (hemi) hemi.intensity = base.hemi * fill
    scene.environmentIntensity = base.env * fill
    renderer.toneMappingExposure = STUDIO_EXPOSURE * STUDIO_EXPOSURE_FINISH[p.finish]
    // A felted grown skin has a faint, broad sheen; on the darker finishes it is what carries the crests' light.
    const roughness = mat.roughness
    mat.roughness = STUDIO_ROUGHNESS[p.finish]
    tile.setStudio(true)
    tile.setRise(p.intro ? p.intro.rise : 1)
    const spreading = growth.active() && !p.intro && growth.draw(subject()!, p.seed)
    if (!spreading) renderer.render(scene, cam)
    tile.setRise(1)
    tile.setStudio(false)
    mat.roughness = roughness
    onFirst()
    onDrawn()
    if (spreading) schedule()
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw() }) }

  return {
    renderer,
    growth,
    warmGrowth() { const of = subject(); if (of) growth.warm(of) },
    setTile(t) { tile = t },
    draw,
    schedule,
    job() {
      const p = read()
      if (!tile || !p.geometry || p.width < 2 || p.intro || p.pose) return null
      return {
        geometry: p.geometry, size: p.size, finish: p.finish, seed: p.seed,
        view: studioView(p.geometry, p.size, p.finish, p.width, p.height, p.tilt, null, 'closeUp', fitDistance),
        width: p.width, height: p.height, pixelRatio: renderer.getPixelRatio(), tile, bakeWith: renderer,
      }
    },
    faceAt: (x, y) => faceAt(renderer.domElement, cam, pivot, fieldGeometry, x, y),
    dispose() {
      if (frame) cancelAnimationFrame(frame)
      growth.dispose()
      if (field) field.dispose()
      key?.dispose()
      groundGeometry.dispose(); groundMaterial.dispose(); paper?.dispose()
    },
  }
}

let still: { renderer: T.WebGLRenderer; stage: Stage; input: StageInput | null } | null = null

/**
 * The close-up as a still of any size, off screen: the same table, pose, framing and studio light as the live view
 * (no drag, no opening, no path-traced refinement). For pictures to save and share (portrait and square posts).
 * One renderer is kept for these. The shared tile material's clipping and the geometry's finish attribute are
 * put back afterwards, so a live view is not disturbed.
 */
export async function renderCloseUp(input: { paper?: boolean; pose?: StagePose; geometry: T.BufferGeometry; size: SizeSpec; finish: FinishId; seed: number; pxW: number; pxH: number }) {
  const tile = await getTileMaterial()
  if (!still) {
    const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    prepareRenderer(renderer)
    renderer.setPixelRatio(1)
    const box: { renderer: T.WebGLRenderer; stage: Stage; input: StageInput | null } = { renderer, stage: null as unknown as Stage, input: null }
    box.stage = createStage(renderer, () => box.input as StageInput, () => {}, () => {})
    box.stage.setTile(tile)
    still = box
  }
  const w = Math.max(2, Math.round(input.pxW)), h = Math.max(2, Math.round(input.pxH))
  still.input = { geometry: input.geometry, size: input.size, finish: input.finish, seed: input.seed, tilt: [0, 0], intro: null, pose: input.pose ?? null, paper: input.paper, width: w, height: h }
  const mat = tile.material as T.MeshStandardMaterial
  const planes = mat.clippingPlanes
  const attr = input.geometry.getAttribute('tileFinish')
  try {
    still.stage.draw()
  } finally {
    mat.clippingPlanes = planes
    if (attr) input.geometry.setAttribute('tileFinish', attr)
  }
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  out.getContext('2d')?.drawImage(still.renderer.domElement, 0, 0)
  return out
}

let flat: T.WebGLRenderer | null = null

/**
 * The straight-on render reads each finish as the close-up does: the close-up's roughness, and a level and warmth
 * that bring the flat face's colour to the close-up's lit face (straight on, the face takes little of a low key).
 */
const FLAT_LOOK: Record<FinishId, { gain: number; warm: [number, number, number] }> = {
  ivory: { gain: 1.28, warm: [1, 0.955, 0.875] },
  rust: { gain: 1.5, warm: [1, 0.77, 0.6] },
  dark: { gain: 1.31, warm: [1, 0.945, 0.87] },
}
const devFlat = () => (process.env.NODE_ENV === 'development' && typeof window !== 'undefined' ? (window as { __tdFlatLook?: Partial<Record<FinishId, { gain: number; warm: [number, number, number] }>> }).__tdFlatLook : undefined)

/** Straight-on render of a wall of tiles, used for the tile image in the brief. */
export async function renderWallFlat(input: { geometry: T.BufferGeometry; layout: WallLayout; finishes: Record<string, FinishId>; light: typeof CLOSE_UP_LIGHT; seed: number; pxW: number; pxH: number; background?: string }) {
  const tile = await getTileMaterial()
  flat ??= new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  prepareRenderer(flat)
  flat.setPixelRatio(1)
  flat.setSize(Math.max(2, Math.round(input.pxW)), Math.max(2, Math.round(input.pxH)), false)
  const W = input.layout.wallWidthMm / 1000, H = input.layout.wallHeightMm / 1000
  const scene = new T.Scene()
  scene.background = new T.Color(input.background ?? '#d9d0c1')
  // The tile material is shared with the live views: its clipping and roughness come back however this ends.
  const mat = tile.material as T.MeshStandardMaterial
  const planes = mat.clippingPlanes, roughness = mat.roughness
  let field: ReturnType<typeof buildField> | null = null
  let key: T.DirectionalLight | null = null
  let joint: T.Mesh | null = null
  try {
    mat.clippingPlanes = wallClip(W, H)
    field = buildField(input.geometry, tile, input.layout, input.finishes, input.seed)
    scene.add(field)
    // The background is the wall paint. Only cast shadows darken it.
    if (input.layout.cells.length) {
      joint = new T.Mesh(new T.PlaneGeometry(W, H), new T.ShadowMaterial({ opacity: 0.46 }))
      joint.position.set(W / 2, H / 2, -0.0001)
      joint.receiveShadow = true
      scene.add(joint)
    }
    key = addLights(scene, input.light, new T.Vector3(W / 2, H / 2, 0), Math.max(W, H) * 1.2)
    // The wall's finish (walls carry one): the most common one in the layout.
    const count = new Map<FinishId, number>()
    for (const f of Object.values(input.finishes)) count.set(f, (count.get(f) ?? 0) + 1)
    const finish = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'ivory'
    const look = devFlat()?.[finish] ?? FLAT_LOOK[finish]
    const warm = new T.Color(...look.warm)
    key.color.multiply(warm)
    scene.traverse(o => { if ((o as T.HemisphereLight).isHemisphereLight) (o as T.HemisphereLight).color.multiply(warm) })
    mat.roughness = STUDIO_ROUGHNESS[finish]
    flat.toneMappingExposure = 0.9 * look.gain
    const cam = new T.OrthographicCamera(0, W, H, 0, 0.01, 20)
    cam.position.set(0, 0, 5)
    flat.render(scene, cam)
    const out = document.createElement('canvas')
    out.width = flat.domElement.width
    out.height = flat.domElement.height
    out.getContext('2d')?.drawImage(flat.domElement, 0, 0)
    return out
  } finally {
    mat.clippingPlanes = planes
    mat.roughness = roughness
    field?.dispose()
    key?.dispose()
    if (joint) { joint.geometry.dispose(); (joint.material as T.Material).dispose() }
  }
}
