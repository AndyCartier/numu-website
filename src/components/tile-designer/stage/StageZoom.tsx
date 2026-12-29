import { useEffectEvent, useLayoutEffect, type RefObject } from 'react'
import type { SnapshotHandle } from '../TileCloseUp'
import type { StageCamera } from './useChapterScroll'
import { STAGE_COPY as words } from '@/lib/tile-designer/copyRound2'

const step = 1.2, least = 0.6
/** A room or a photo is a picture of a fixed size: past this it would only turn soft. */
const max = { tile: 3, picture: 2 }

/**
 * Magnify the live picture only. Snapshot canvases and the study label stay at native size. The close-up moves its
 * camera, so it stays sharp and never shows an edge; the first step back shows the whole tile. A wall, a room or a
 * photo already fills the stage, so it zooms in only, and is drawn finer once it rests there (onRest).
 */
export default function StageZoom({ stage, tile, camera, frame, onRest }: {
  stage: RefObject<HTMLDivElement | null>
  tile: RefObject<SnapshotHandle | null>
  camera: RefObject<StageCamera>
  frame: string
  /** The zoom a wall, room or photo came to rest at; 1 when it is back at its own size. */
  onRest: (zoom: number) => void
}) {
  const settled = useEffectEvent(onRest)
  useLayoutEffect(() => {
    const root = stage.current
    if (!root) return
    const picture = root.querySelector<HTMLElement>('.td-viewport')!
    const plus = root.querySelector<HTMLButtonElement>('[data-zoom="in"]')!
    const minus = root.querySelector<HTMLButtonElement>('[data-zoom="out"]')!
    const back = root.querySelector<HTMLButtonElement>('[data-zoom="reset"]')!
    const cam = camera.current
    const view = root.dataset.view
    let zoom = 1
    let pinch = 0
    let rest = 0
    let turned = false
    let press: { x: number; y: number } | null = null
    const offer = () => {
      const show = turned || Math.abs(zoom - 1) > 0.001
      if (!show && back === document.activeElement) plus.focus({ preventScroll: true })
      back.hidden = !show
    }
    const set = (value: number, direct = false) => {
      const tileView = view === 'tile'
      const min = tileView ? least * cam.fit : 1, most = tileView ? max.tile : max.picture
      zoom = Math.max(min, Math.min(most, value))
      picture.toggleAttribute('data-direct', direct)
      picture.style.scale = tileView ? '1' : String(zoom)
      cam.goal = tileView ? zoom : 1
      if (direct) cam.out = cam.goal
      cam.run()
      // aria-disabled, not disabled: a button at its limit keeps the keyboard's place.
      plus.setAttribute('aria-disabled', String(zoom >= most))
      minus.setAttribute('aria-disabled', String(zoom <= min))
      offer()
      window.clearTimeout(rest)
      rest = window.setTimeout(() => settled(tileView ? 1 : zoom), 350)
    }
    const reset = () => {
      turned = false
      set(1)
      tile.current?.resetTilt()
    }
    // The steps stop at the chapter's own frame, and from there one step reaches the whole tile.
    const whole = () => (view === 'tile' ? cam.fit : 1)
    const closer = () => set(zoom > 0.999 ? zoom * step : zoom > whole() * 0.999 ? 1 : Math.min(whole(), zoom * step))
    const farther = () => set(zoom > 1.001 ? Math.max(1, zoom / step) : zoom > whole() * 1.001 ? whole() : zoom / step)
    const key = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], [role="slider"]')) return
      if (event.key === '+' || event.key === '=') closer()
      else if (event.key === '-') farther()
      else if (event.key === '0') reset()
      else return
      event.preventDefault()
    }
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      set(zoom * Math.exp(-event.deltaY * (event.deltaMode ? 0.05 : 0.003)), true)
    }
    const distance = ({ touches }: TouchEvent) => Math.hypot(
      touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY,
    )
    const start = (event: TouchEvent) => {
      if (event.touches.length !== 2) return
      event.preventDefault()
      pinch = distance(event) / zoom
    }
    const move = (event: TouchEvent) => {
      if (!pinch || event.touches.length !== 2) return
      event.preventDefault()
      set(distance(event) / pinch, true)
    }
    const stop = () => { pinch = 0 }
    const guard = (event: PointerEvent) => {
      if (pinch && event.pointerType === 'touch') event.stopPropagation()
      else if (press && !turned && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 3) {
        turned = true
        offer()
      }
    }
    const down = (event: PointerEvent) => {
      if (view === 'tile' && event.target instanceof HTMLCanvasElement) press = { x: event.clientX, y: event.clientY }
    }
    const up = () => { press = null }
    reset()
    const cleanup = new AbortController()
    const { signal } = cleanup
    plus.addEventListener('click', closer, { signal })
    minus.addEventListener('click', farther, { signal })
    back.addEventListener('click', reset, { signal })
    root.addEventListener('pointerdown', down, { capture: true, signal })
    for (const end of ['pointerup', 'pointercancel']) window.addEventListener(end, up, { capture: true, signal })
    window.addEventListener('keydown', key, { signal })
    root.addEventListener('wheel', wheel, { passive: false, signal })
    root.addEventListener('pointermove', guard, { capture: true, signal })
    root.addEventListener('touchstart', start, { passive: false, signal })
    root.addEventListener('touchmove', move, { passive: false, signal })
    root.addEventListener('touchend', stop, { signal })
    root.addEventListener('touchcancel', stop, { signal })
    const tools = root.parentElement?.querySelector('.td-tools')
    tools?.addEventListener('input', reset, { signal })
    tools?.addEventListener('click', reset, { signal })
    return () => { cleanup.abort(); window.clearTimeout(rest) }
  }, [stage, tile, camera, frame])

  return (
    <div className="td-zoom">
      <button type="button" className="td-zoom-reset" aria-keyshortcuts="0" data-zoom="reset" hidden>{words.resetView}</button>
      <button type="button" aria-label={words.zoomOut} aria-keyshortcuts="-" data-zoom="out">−</button>
      <button type="button" aria-label={words.zoom} aria-keyshortcuts="+" data-zoom="in">+</button>
    </div>
  )
}
