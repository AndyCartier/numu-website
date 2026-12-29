import { useLayoutEffect, useState, type RefObject } from 'react'
import type { InstancedMesh } from 'three'
import { wallAnchor } from '@/lib/tile-designer/layout'
import type { WallCell, WallLayout } from '@/lib/tile-designer/types'
import { createWallReveal } from './wallReveal'

export type SendReveal = ReturnType<typeof createSendReveal>

function createSendReveal() {
  const timing = createWallReveal()
  let frame = 0
  let complete: (() => void) | undefined
  let settle: Animation | undefined
  let label: HTMLElement | null = null

  function finish() {
    cancelAnimationFrame(frame)
    timing.finish()
    complete?.()
    complete = undefined
    settle?.cancel()
    if (label) delete label.dataset.revealing
  }

  return {
    finish,
    pending: () => !timing.done(),
    listen(stage: HTMLElement, jumpY: RefObject<number | null>, onPhotoRest?: () => void) {
      if (timing.done()) return
      const motion = matchMedia('(prefers-reduced-motion: reduce)')
      if (motion.matches) { finish(); return }
      label = stage.querySelector('.td-signature')
      // Send becomes active part way through the index's scroll. A room can
      // start under the dissolve. Keep a confirmed photo still until arrival.
      let rest = 0
      const waitForPhoto = () => {
        if (!onPhotoRest || timing.done()) return
        window.clearTimeout(rest)
        rest = window.setTimeout(onPhotoRest, 60)
      }
      waitForPhoto()
      const scroll = (event: Event) => {
        // Scroll restoration and layout shifts can precede the first plate.
        if (!timing.active() && !settle) { waitForPhoto(); return }
        if (event.target !== document || window.scrollY !== jumpY.current) finish()
      }
      const inputs = ['wheel', 'pointerdown', 'touchstart', 'keydown', 'click', 'input', 'change', 'submit', 'pagehide']
      const options = { capture: true, passive: true }
      for (const event of inputs) window.addEventListener(event, finish, options)
      window.addEventListener('scroll', scroll, options)
      motion.addEventListener('change', finish)
      return () => {
        window.clearTimeout(rest)
        for (const event of inputs) window.removeEventListener(event, finish, true)
        window.removeEventListener('scroll', scroll, true)
        motion.removeEventListener('change', finish)
        if (complete || settle) finish()
        label = null
      }
    },
    play(field: InstancedMesh, layout: WallLayout, paint: () => void, restore: () => void) {
      const cells = field.userData.cells as WallCell[]
      const anchor = wallAnchor(layout)
      if (!timing.start(cells, anchor ? cells.indexOf(anchor) : 0, false)) { restore(); return }
      const matrices = field.instanceMatrix.array
      const original = matrices.slice()
      if (label) label.dataset.revealing = ''
      complete = () => {
        matrices.set(original)
        field.instanceMatrix.needsUpdate = true
        restore()
      }
      // Only the three basis columns scale. The centre, rotation and instance
      // index (finish and grain) come from the already placed field.
      const draw = () => {
        for (let i = 0; i < cells.length; i++) {
          const scale = timing.shown(i)
          const base = i * 16
          for (let j = base; j < base + 12; j++) matrices[j] = original[j] * scale
        }
        field.instanceMatrix.needsUpdate = true
        paint()
      }
      const tick = (now: number) => {
        timing.advance(now)
        if (timing.done()) {
          finish()
          settle = label?.animate([{ opacity: 0.6, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }],
            { duration: 240, easing: 'cubic-bezier(.2,.7,.2,1)' })
          return
        }
        draw()
        frame = requestAnimationFrame(tick)
      }
      tick(performance.now())
    },
  }
}

export function useSendReveal(
  send: boolean, photo: boolean, stage: RefObject<HTMLElement | null>, jumpY: RefObject<number | null>,
) {
  const [reveal] = useState(createSendReveal)
  const [photoAtRest, setPhotoAtRest] = useState(false)
  useLayoutEffect(() => {
    if (send && stage.current) return reveal.listen(stage.current, jumpY, photo ? () => setPhotoAtRest(true) : undefined)
  }, [send, photo, stage, jumpY, reveal])
  return send && (!photo || photoAtRest) ? reveal : undefined
}
