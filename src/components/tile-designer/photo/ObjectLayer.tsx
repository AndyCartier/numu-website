import { useRef, useState, type PointerEvent } from 'react'
import { centre, hit, insert, move, outline, path, remove, type Shape } from './shapes'
import type { Pt } from './homography'
import Loupe from './Loupe'

type Props = {
  dim: { w: number; h: number }; quad: Pt[]; photo: HTMLCanvasElement | null
  shapes: Shape[]; selected: number; select: (index: number) => void
  change: (index: number, s: Shape | null, message: string) => void
  announce: (message: string) => void; toPhoto: (e: PointerEvent) => Pt
}

export default function ObjectLayer({ dim, quad, photo, shapes, selected, select, change, announce, toPhoto }: Props) {
  const action = useRef<{ id: number; start: Pt; x: number; y: number; time: number; drag: boolean; object: number; kind: string; index: number } | null>(null)
  const [draft, setDraft] = useState<{ shape: Shape; index: number } | null>(null)
  const current = shapes[selected]
  const active = draft?.shape ?? current
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || e.button !== 0 || action.current) return
    const start = toPhoto(e), radius = 22 * dim.w / e.currentTarget.getBoundingClientRect().width
    const order = shapes.map((_, i) => i).reverse().filter(i => i !== selected)
    if (current) order.unshift(selected)
    const hits = order.map(object => ({ object, ...hit(shapes[object], start, radius, object === selected) }))
    const target = hits.find(h => h.kind !== 'outside' && h.kind !== 'inside') ?? hits.find(h => h.kind === 'inside')
    action.current = {
      id: e.pointerId, start, x: e.clientX, y: e.clientY, time: e.timeStamp, drag: false,
      ...(target ?? { object: -1, index: -1, kind: 'outside' })
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function update(e: PointerEvent) {
    const a = action.current
    if (!a || a.id !== e.pointerId) return
    if (Math.hypot(e.clientX - a.x, e.clientY - a.y) > 8) a.drag = true
    if (!a.drag || (a.kind !== 'point' && a.kind !== 'grip')) return
    const p = toPhoto(e)
    return move(shapes[a.object], a.index, [p[0] - a.start[0], p[1] - a.start[1]], dim)
  }
  const cancel = () => { action.current = null; setDraft(null) }
  function drop(i: number) {
    if (i === -1) return change(selected, null, 'Object removed.')
    const next = remove(current, i)
    if (next === current) return announce('An object needs 3 points. Use Remove object.')
    change(selected, next, 'Point removed.')
  }
  function split(object: number, i: number, p: Pt) {
    const s = shapes[object]
    const next = insert(s, i, [Math.max(0, Math.min(dim.w, p[0])), Math.max(0, Math.min(dim.h, p[1]))])
    if (next === s) return announce('This object has the most points it can.')
    change(object, next, 'Point added.')
  }
  const up = (e: PointerEvent) => {
    const a = action.current
    if (!a || a.id !== e.pointerId) return
    const next = update(e)
    cancel()
    if (next) return change(a.object, next, a.index < 0 ? 'Object moved.' : 'Point moved.')
    if (a.drag || e.timeStamp - a.time >= 500) return
    if (a.kind === 'point') drop(a.index)
    else if (a.kind === 'edge') split(a.object, a.index, a.start)
    else select(a.object)
  }
  const loupe = draft?.shape.points[draft.index]
  return <div className="td-object-layer absolute inset-0" style={{ touchAction: 'pan-y pinch-zoom' }}
    onPointerDown={down} onPointerMove={e => { const next = update(e); if (next && action.current) setDraft({ shape: next, index: action.current.index }) }}
    onPointerUp={up} onPointerCancel={cancel}>
    <svg aria-hidden="true" className="absolute inset-0 h-full w-full pointer-events-none" viewBox={`0 0 ${dim.w} ${dim.h}`}>
      <polygon points={quad.map(p => p.join(',')).join(' ')} fill="none" stroke="#f5f1e8" opacity=".6" vectorEffect="non-scaling-stroke" />
      {shapes.map((s, i) => {
        const chosen = i === selected, d = path(chosen ? active : s)
        return <g key={i}>
          <path d={d} fill={chosen ? 'rgba(53,208,232,.16)' : 'none'} stroke="#1A1714" strokeWidth="4" vectorEffect="non-scaling-stroke" />
          <path d={d} fill="none" stroke="#35D0E8" strokeWidth={chosen ? 3 : 2} strokeDasharray="8 5" vectorEffect="non-scaling-stroke" />
        </g>
      })}
    </svg>
    {active && [...active.points, centre(active.points)].map(([x, y], j) => {
      const grip = j === active.points.length, i = grip ? -1 : j
      return <button key={i} type="button" className={`td-handle ${grip ? 'td-grip' : 'td-point'}`}
        style={{ left: x / dim.w * 100 + '%', top: y / dim.h * 100 + '%', touchAction: 'none' }}
        aria-label={grip ? `Move object ${selected + 1}` : `Object ${selected + 1}, point ${i + 1} of ${active.points.length}`}
        onClick={e => {
          if (e.detail !== 0 || grip) return
          const a = active.points[i], b = active.points[(i + 1) % active.points.length]
          split(selected, i, active.soft ? outline(active)[16 * i + 8].p : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
        }}
        onKeyDown={e => {
          if (grip && e.key === 'Tab' && !e.shiftKey) {
            e.preventDefault()
            document.querySelector<HTMLElement>('.td-step-line button')?.focus({ preventScroll: true })
            return
          }
          if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); drop(i); return }
          const u = Math.max(dim.w, dim.h) * (e.shiftKey ? .02 : .004)
          const dirs: Record<string, Pt> = { ArrowLeft: [-u, 0], ArrowRight: [u, 0], ArrowUp: [0, -u], ArrowDown: [0, u] }
          if (dirs[e.key]) {
            e.preventDefault()
            change(selected, move(current, i, dirs[e.key], dim), grip ? 'Object moved.' : 'Point moved.')
          }
        }}><span aria-hidden="true">{grip ? '✥' : ''}</span></button>
    })}
    {loupe && <Loupe source={photo} x={loupe[0]} y={loupe[1]} photoW={dim.w} photoH={dim.h} />}
  </div>
}
