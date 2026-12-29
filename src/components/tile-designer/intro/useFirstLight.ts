'use client'

/**
 * useFirstLight: the opening of the close-up ("First light", concept appendix B).
 *
 *   const intro = useFirstLight(tileRef, { finalAzimuthDeg: 155, finalElevationDeg: 30, shared })
 *   <TileCloseUp ref={tileRef} onFirstFrame={intro.onFirstFrame} ... />
 *   <div className="td-stage" data-intro={intro.phase}> ... <WallLabel phase={intro.phase} line={intro.line} ... />
 *   call intro.skip() on any design change and any view change.
 *
 * willPlay is decided on the first render: the session flag 'numu-td-intro' is unset, prefers-reduced-motion is
 * not 'reduce' and the page is visible. If it plays, frame 0 (a flat tile in near darkness) is handed to the
 * close-up before its first draw, so the first frame anyone sees is intro frame 0, never the final tile.
 * The timeline starts on onFirstFrame and drives closeUp.setIntro once per animation frame, then setIntro(null).
 *
 * It jumps to the end at once on pointerdown, keydown, wheel or touchstart anywhere, on the page going hidden,
 * on skip(), when the first four frame intervals have a median over 34 ms, and it never starts if the first
 * frame is not ready within 1500 ms of mounting.
 *
 * phase: 'off' never played (reduced motion, already seen), 'playing', 'done' (ended or skipped).
 * line: the opening line while it shows in the wall label, then null.
 *
 * Development only: ?introClock=manual stops the clock and exposes window.__tdIntro = { ready, set(t) } so a
 * headless script can step the timeline; the deadline and the frame guard are off in that mode.
 */
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { SnapshotHandle } from '../TileCloseUp'
import { COPY } from '@/lib/tile-designer/copy'
import { INTRO, introAt, type FinalLight } from './curves'

export type IntroPhase = 'off' | 'playing' | 'done'
export type FirstLight = { phase: IntroPhase; willPlay: boolean; skip(): void; onFirstFrame(): void; line: string | null }
export type FirstLightOptions = FinalLight & { shared: boolean }

export const INTRO_FLAG = 'numu-td-intro'
const FIRST_FRAME_DEADLINE_MS = 1500
const SLOW_FRAME_MS = 34
const SKIP_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const

type Decision = { willPlay: boolean; reduced: boolean; manual: boolean }
type Controller = { start(): void; finish(): void }
type ManualClock = { ready: boolean; set(t: number): void }

function decide(): Decision {
  if (typeof window === 'undefined') return { willPlay: false, reduced: false, manual: false }
  const manual = process.env.NODE_ENV !== 'production' && new URLSearchParams(window.location.search).get('introClock') === 'manual'
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let seen = false
  try { seen = window.sessionStorage.getItem(INTRO_FLAG) !== null } catch { /* storage blocked: treat as unseen */ }
  const hidden = document.visibilityState === 'hidden'
  return { willPlay: !reduced && (manual || (!seen && !hidden)), reduced, manual }
}

function markSeen() {
  try { window.sessionStorage.setItem(INTRO_FLAG, 'seen') } catch { /* storage blocked */ }
}

export function useFirstLight(closeUp: RefObject<SnapshotHandle | null>, opts: FirstLightOptions): FirstLight {
  const [decision] = useState(decide)
  const [phase, setPhase] = useState<IntroPhase>(decision.willPlay ? 'playing' : 'off')
  const [lineOn, setLineOn] = useState(decision.willPlay)
  const final = useRef<FinalLight>({ finalAzimuthDeg: opts.finalAzimuthDeg, finalElevationDeg: opts.finalElevationDeg })
  const ctl = useRef<Controller | null>(null)

  // Declared first so the mount effect below already sees the current final light.
  useLayoutEffect(() => {
    final.current = { finalAzimuthDeg: opts.finalAzimuthDeg, finalElevationDeg: opts.finalElevationDeg }
  }, [opts.finalAzimuthDeg, opts.finalElevationDeg])

  useLayoutEffect(() => {
    if (decision.reduced) markSeen()
    if (!decision.willPlay) return
    // A layout effect runs before TileCloseUp's mount effect has loaded anything, so its first draw is frame 0.
    let state: 'waiting' | 'running' | 'over' = 'waiting'
    let raf = 0, t0 = 0, handed = false
    const stamps: number[] = []

    const detach = () => {
      for (const e of SKIP_EVENTS) document.removeEventListener(e, finish, true)
      document.removeEventListener('visibilitychange', onVisibility)
      clearTimeout(deadline)
      cancelAnimationFrame(raf)
    }
    function finish() {
      if (state === 'over') return
      // A skip before the first frame still counts as seen, so the opening does not replay on reload.
      if (!decision.manual) markSeen()
      state = 'over'
      detach()
      closeUp.current?.setIntro(null)
      setLineOn(false)
      setPhase('done')
    }
    const apply = (t: number) => {
      if (t >= INTRO.end) { finish(); return }
      closeUp.current?.setIntro(introAt(t, final.current))
      if (!handed && t >= INTRO.handover) { handed = true; setLineOn(false) }
    }
    const tick = (now: number) => {
      if (state !== 'running') return
      if (!decision.manual && stamps.length < 5) {
        stamps.push(now)
        if (stamps.length === 5) {
          const gaps = stamps.slice(1).map((s, i) => s - stamps[i]).sort((a, b) => a - b)
          if ((gaps[1] + gaps[2]) / 2 > SLOW_FRAME_MS) { finish(); return }
        }
      }
      apply(Math.max(0, now - t0))
      if (state === 'running') raf = requestAnimationFrame(tick)
    }
    function onVisibility() { if (document.visibilityState === 'hidden') finish() }

    for (const e of SKIP_EVENTS) document.addEventListener(e, finish, { capture: true, passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    const deadline = decision.manual ? 0 : window.setTimeout(() => { if (state === 'waiting') finish() }, FIRST_FRAME_DEADLINE_MS)
    closeUp.current?.setIntro(introAt(0, final.current))

    const manual: ManualClock | null = decision.manual ? {
      ready: false,
      set(t: number) {
        if (state === 'over') return
        state = 'running'
        if (t < INTRO.handover && handed) { handed = false; setLineOn(true) }
        apply(t)
      },
    } : null
    if (manual) Object.assign(window, { __tdIntro: manual })

    ctl.current = {
      start() {
        if (manual) { manual.ready = true; markSeen(); return }
        if (state !== 'waiting') return
        state = 'running'
        markSeen()
        t0 = performance.now()
        raf = requestAnimationFrame(tick)
      },
      finish,
    }
    return () => {
      detach()
      ctl.current = null
      if (manual) Reflect.deleteProperty(window, '__tdIntro')
    }
  }, [closeUp, decision])

  const skip = useCallback(() => ctl.current?.finish(), [])
  const onFirstFrame = useCallback(() => ctl.current?.start(), [])
  const line = lineOn ? (opts.shared ? COPY.opening.lineShared : COPY.opening.line) : null
  return { phase, willPlay: decision.willPlay, skip, onFirstFrame, line }
}
