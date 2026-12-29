'use client'

import { useEffect, useRef, type RefObject } from 'react'

const EASE = 'cubic-bezier(.23, 1, .32, 1)'

/**
 * The close-up's answer to a change of the tile: when `key` changes while `on`, the render under `selector` settles
 * from 0.988 to 1 in 420 ms on the designer's ease-out, as a tile set down on a bench. Never an overshoot, never
 * on the first render, never when the view itself changed (the view has its own entrance), and not at all under
 * reduced motion. Only discrete changes belong in the key (a shape, a size, a tone, a new variation): a slider
 * that is being dragged would make it shiver.
 */
export function useSettle(root: RefObject<HTMLElement | null>, selector: string, key: string, on: boolean) {
  const last = useRef<{ key: string; on: boolean } | null>(null)
  useEffect(() => {
    const prev = last.current
    last.current = { key, on }
    if (!prev || !on || !prev.on || prev.key === key) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const el = root.current?.querySelector<HTMLElement>(selector)
    if (!el?.animate) return
    for (const a of el.getAnimations()) if (a.id === 'td-settle') a.cancel()
    const anim = el.animate([{ scale: '0.988' }, { scale: '1' }], { duration: 420, easing: EASE })
    anim.id = 'td-settle'
  }, [root, selector, key, on])
}
