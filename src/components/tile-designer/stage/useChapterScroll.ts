import { useEffectEvent, useLayoutEffect, useRef, type RefObject } from 'react'
import type { SnapshotHandle } from '../TileCloseUp'
import { CHAPTERS, type ChapterId } from './chapters'
import { framing, type Scene } from './framing'

/** The step back from a chapter's frame, set by the zoom control: fit is the step that shows the whole tile. */
export type StageCamera = { fit: number; out: number; goal: number; run: () => void }

/** A pause this long counts as the end of a scroll. */
const REST_MS = 200

const reduceMotion = '(prefers-reduced-motion: reduce)'

export function useChapterScroll(
  tile: RefObject<SnapshotHandle | null>, stage: RefObject<HTMLDivElement | null>,
  initial: ChapterId, activate: (id: ChapterId) => void, scene: Scene, keepPhoto: boolean,
) {
  const index = useRef<HTMLElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const current = useRef(CHAPTERS.findIndex(c => c.id === initial))
  const onCross = useEffectEvent(activate)

  const destination = useRef<HTMLElement | null>(null)
  const animation = useRef(0)
  // Distinguish the index's own scroll events from a visitor interrupting Send.
  const jumpY = useRef<number | null>(null)
  const camera = useRef<StageCamera>({ fit: 1, out: 1, goal: 1, run: () => {} })
  // Where the pictures dissolve, a scroll that stops part way glides on to the frame of the chapter it stopped in,
  // so exactly one picture is on the stage at rest. offset is the distance between the scroll and the stage.
  const settle = useRef({ offset: 0, goal: 0, resting: false })

  function jump(id: ChapterId, instant = false) {
    const section = track.current?.querySelector<HTMLElement>(`[data-chapter="${id}"]`)
    if (!section) return
    cancelAnimationFrame(animation.current)
    animation.current = 0
    destination.current = section
    section.focus({ preventScroll: true })
    const motion = matchMedia(reduceMotion)
    if (instant || motion.matches) {
      section.scrollIntoView({ block: 'start', behavior: 'instant' })
      jumpY.current = window.scrollY
      return
    }
    const start = window.scrollY, time = performance.now()
    const offset = parseFloat(getComputedStyle(section).scrollMarginTop)
    // Resolve the destination on each frame. A room or form may finish
    // loading during a long index jump, changing the chapter's position.
    const move = (now: number) => {
      const t = motion.matches ? 1 : Math.min(1, Math.max(0, now - time) / 650)
      const end = window.scrollY + section.getBoundingClientRect().top - offset
      window.scrollTo({ top: start + (end - start) * t * t * (3 - 2 * t), behavior: 'instant' })
      jumpY.current = window.scrollY
      animation.current = t < 1 ? requestAnimationFrame(move) : 0
    }
    animation.current = requestAnimationFrame(move)
  }

  useLayoutEffect(() => {
    const cancel = () => {
      cancelAnimationFrame(animation.current)
      animation.current = 0
      destination.current = null
      jumpY.current = null
    }
    if (initial !== 'shape') {
      destination.current = track.current?.querySelector<HTMLElement>(`[data-chapter="${initial}"]`) ?? null
      destination.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
      jumpY.current = window.scrollY
    }
    const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown']
    for (const event of inputs) window.addEventListener(event, cancel, { capture: true, passive: true })
    return () => {
      cancel()
      for (const event of inputs) window.removeEventListener(event, cancel, true)
    }
  }, [initial])

  const { size, layout, plate } = scene
  useLayoutEffect(() => {
    const bar = index.current, container = track.current, el = stage.current
    if (!bar || !container || !el) return
    const sections = CHAPTERS.map(c => container.querySelector<HTMLElement>(`[data-chapter="${c.id}"]`)!)
    const motion = matchMedia(reduceMotion)
    let project: ReturnType<typeof framing>
    const cam = camera.current, ease = settle.current
    let raw = 0, position = -1, drawnOut = 1
    let loop = 0, last = 0, rest = 0
    let top = 0, space = 1
    const update = () => {
      let progress = 0
      for (let i = 1; i < sections.length; i++) {
        // Short chapters need only their own height to reach the next frame.
        const interval = Math.min(space, sections[i - 1].offsetHeight)
        const y = (sections[i].getBoundingClientRect().top - top) / Math.max(1, interval)
        if (y >= 0.84) break
        progress = i - 1 + Math.min(1, (0.84 - y) / 0.76)
      }
      const next = Math.round(progress)
      if (next !== current.current) {
        current.current = next
        onCross(CHAPTERS[next].id)
      }
      raw = progress
      paint()
    }
    const paint = () => {
      const value = motion.matches ? Math.round(raw) : raw + ease.offset
      if (position === value && drawnOut === cam.out) return
      position = value
      drawnOut = cam.out
      const frame = project(value, cam.out, keepPhoto)
      cam.fit = frame.fit
      if (frame.wall < 1 && frame.room < 1) tile.current?.setPose(frame.pose)
      el.style.setProperty('--td-wall', String(frame.wall))
      el.style.setProperty('--td-after-size', value >= 3 ? '1' : '0')
      el.style.setProperty('--td-approach', value < 3 && frame.wall > 0 ? frame.wallTransform : 'none')
      el.style.setProperty('--td-wall-transform', frame.wall > 0 ? frame.wallTransform : 'none')
      el.style.setProperty('--td-room', String(frame.room))
      el.style.setProperty('--td-room-zoom', frame.room > 0 ? String(frame.roomZoom) : '1')
      el.style.setProperty('--td-photo', String(frame.photo))
    }
    const settled = () => (raw > 2 ? Math.round(raw) - raw : 0)
    const near = (from: number, to: number, k: number) => {
      const v = from + (to - from) * k
      return Math.abs(to - v) < 0.002 ? to : v
    }
    const tick = (now: number) => {
      const dt = Math.min(50, Math.max(0, now - last))
      last = now
      const k = motion.matches ? 1 : 1 - Math.exp(-dt / 100)
      ease.offset = near(ease.offset, ease.goal, k)
      cam.out = near(cam.out, cam.goal, k)
      paint()
      loop = ease.offset !== ease.goal || cam.out !== cam.goal ? requestAnimationFrame(tick) : 0
    }
    const run = () => {
      if (loop) return
      last = performance.now()
      loop = requestAnimationFrame(tick)
    }
    const restSoon = () => {
      window.clearTimeout(rest)
      rest = window.setTimeout(() => { ease.resting = true; ease.goal = settled(); run() }, REST_MS)
    }
    const onScroll = () => {
      ease.resting = false
      ease.goal = 0
      update()
      if (ease.offset) run()
      restSoon()
    }
    cam.run = run
    const measure = () => {
      const css = getComputedStyle(el)
      const controls = css.getPropertyValue('--td-overlay').trim() === '1' ? bar.offsetWidth : 0
      project = framing({ size, layout, plate }, el.clientWidth, el.clientHeight, controls, css.direction === 'rtl')
      top = parseFloat(getComputedStyle(bar).top) + bar.offsetHeight
      space = Math.max(1, window.innerHeight - top)
      const target = destination.current
      if (target && !animation.current && Math.abs(target.getBoundingClientRect().top - top) > 1) {
        target.scrollIntoView({ block: 'start', behavior: 'instant' })
        jumpY.current = window.scrollY
      }
      position = -1
      update()
      if (ease.resting) {
        // The page changed under a stage at rest: it stays on its frame.
        ease.goal = settled()
        ease.offset = ease.goal
        paint()
      } else restSoon()
    }
    measure()
    if (cam.out !== cam.goal) run()
    const revealFocus = (event: FocusEvent) => {
      const target = event.target
      if (!(target instanceof HTMLElement || target instanceof SVGElement) || target.matches('[data-chapter]') || target.closest('.td-draw') || !target.matches(':focus-visible')) return
      const rect = target.getBoundingClientRect()
      if (rect.top < top + 8 || rect.bottom > window.innerHeight - 56) target.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    }
    container.addEventListener('focusin', revealFocus)
    const resize = new ResizeObserver(measure)
    for (const element of [bar, el, ...sections]) resize.observe(element)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', measure)
    motion.addEventListener('change', update)
    return () => {
      cancelAnimationFrame(loop)
      window.clearTimeout(rest)
      cam.run = () => {}
      resize.disconnect()
      container.removeEventListener('focusin', revealFocus)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', measure)
      motion.removeEventListener('change', update)
    }
  }, [stage, tile, size, layout, plate, keepPhoto])

  return { index, track, jump, camera, jumpY }
}
