/**
 * The raking light that follows the hand, in the Relief chapter only.
 *
 * With a mouse or a pen: moving over the tile without pressing carries the key light with it, as a lamp brought in
 * from the left. At the left edge it lies low and the shadows run long; further in it rises and they draw back;
 * up and down it swings round the corner of the relief. It never comes to the front or straight along the ribs,
 * where the relief would go flat. Pressing still turns the tile; the light waits where it is meanwhile. On devices without hover the light makes two slow passes instead,
 * waiting while a finger is down, and one more after a touch on the tile. Off the tile, or in another chapter, it
 * eases back to the chapter's own light and stops: at rest nothing is drawn and the picture is the default one.
 * Reduced motion: the light stays where it is.
 */
import * as T from 'three'

type Light = { azimuthDeg: number; elevationDeg: number }

/** Azimuth with the hand at the top and at the bottom of the tile; elevation at its left and right edges. */
const TOP_DEG = 138, BOTTOM_DEG = 208
const LEFT_DEG = 8, RIGHT_DEG = 25
/** Stiffness of the critically damped follow, per second: towards the hand, and back to rest. */
const FOLLOW = 9, RETURN = 5
const PASS_MS = 9000, PASSES = 2, SWEEP_WAIT_MS = 700
const MAX_STEP_MS = 34, SLOW_FRAME_MS = 34

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

/** Where a point of the screen meets the tile's face, -1..1 across and up; null beside the tile. */
export function faceAt(canvas: HTMLElement, camera: T.PerspectiveCamera, pivot: T.Object3D, geometry: T.BufferGeometry | null, x: number, y: number): [number, number] | null {
  const box = geometry?.boundingBox ?? (geometry?.computeBoundingBox(), geometry?.boundingBox)
  if (!box) return null
  const r = canvas.getBoundingClientRect()
  const ray = new T.Raycaster()
  ray.setFromCamera(new T.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), camera)
  ray.ray.applyMatrix4(pivot.matrixWorld.clone().invert())
  const hit = ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 0, 1), -box.max.z), new T.Vector3())
  if (!hit) return null
  const u = hit.x / box.max.x, v = hit.y / box.max.y
  return Math.abs(u) <= 1 && Math.abs(v) <= 1 ? [u, v] : null
}

export function createHandLight(canvas: HTMLElement, face: (x: number, y: number) => [number, number] | null, schedule: () => void) {
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const noHover = matchMedia('(hover: none)')
  let on = false, muted = false
  let hand: [number, number] | null = null
  // How far the light is from the chapter's own, and how fast it is going: azimuth, elevation.
  const off = [0, 0], speed = [0, 0]
  let last = 0
  let sweep: { ms: number; end: number } | null = null
  let touching = false, gaps: number[] = []

  const start = (passes: number) => {
    if (!on || still.matches || !noHover.matches) return
    sweep = { ms: passes === PASSES ? -SWEEP_WAIT_MS : 0, end: passes * PASS_MS }
    gaps = []
    schedule()
  }
  const onMove = (e: PointerEvent) => {
    if (!on || e.pointerType === 'touch' || e.buttons || still.matches) return
    const next = face(e.clientX, e.clientY)
    if (!next && !hand) return
    hand = next
    schedule()
  }
  const onLeave = () => { if (hand) { hand = null; schedule() } }
  const onTouch = (e: TouchEvent) => {
    touching = e.touches.length > 0
    if (touching || !on) return
    if (sweep) schedule()
    else if (e.target === canvas) start(1)
  }
  const touches = ['touchstart', 'touchend', 'touchcancel'] as const
  canvas.addEventListener('pointermove', onMove)
  canvas.addEventListener('pointerleave', onLeave)
  for (const t of touches) window.addEventListener(t, onTouch, { passive: true })

  return {
    enable(next: boolean) {
      if (on === next) return
      on = next
      hand = null
      sweep = null
      if (on) start(PASSES)
      else schedule()
    },
    /** Pictures are taken in the default light. */
    mute(next: boolean) { muted = next; if (!next) schedule() },
    /** The light for this frame; asks for another frame while it is moving. */
    apply<L extends Light>(rest: L): L {
      if (muted) return rest
      const now = performance.now()
      const gap = last ? now - last : 0
      const step = Math.min(gap || 16, MAX_STEP_MS)
      last = now
      let at = hand
      if (sweep && !touching) {
        if (gap && gaps.length < 6) gaps.push(gap)
        sweep.ms += step
        if (sweep.ms >= sweep.end || (gaps.length === 6 && [...gaps].sort((a, b) => a - b)[3] > SLOW_FRAME_MS)) sweep = null
      }
      if (sweep && sweep.ms > 0) {
        const turn = (sweep.ms / PASS_MS) * 2 * Math.PI
        at = [-0.1 - 0.7 * Math.cos(turn), 0.7 * Math.sin(turn)]
      }
      let goal = [0, 0]
      if (at) {
        const u = clamp(at[0] / 0.8, -1, 1), v = clamp(at[1] / 0.8, -1, 1)
        goal = [TOP_DEG + (BOTTOM_DEG - TOP_DEG) * (1 - v) / 2 - rest.azimuthDeg, LEFT_DEG + (RIGHT_DEG - LEFT_DEG) * (u + 1) / 2 - rest.elevationDeg]
      }
      const k = at ? FOLLOW : RETURN, dt = step / 1000
      let busy = !!sweep && !touching
      for (let i = 0; i < 2; i++) {
        // Critically damped, solved exactly for the step, so it never overshoots whatever the frame rate.
        const d = off[i] - goal[i], b = speed[i] + k * d, e = Math.exp(-k * dt)
        off[i] = goal[i] + (d + b * dt) * e
        speed[i] = (speed[i] - k * b * dt) * e
        if (Math.abs(off[i] - goal[i]) < 0.03 && Math.abs(speed[i]) < 0.3) { off[i] = goal[i]; speed[i] = 0 } else busy = true
      }
      if (busy) schedule()
      else last = 0
      return off[0] || off[1] ? { ...rest, azimuthDeg: rest.azimuthDeg + off[0], elevationDeg: rest.elevationDeg + off[1] } : rest
    },
    dispose() {
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerleave', onLeave)
      for (const t of touches) window.removeEventListener(t, onTouch)
    },
  }
}
