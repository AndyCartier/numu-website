import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { COPY } from '@/lib/tile-designer/copy'
import { markLimits } from '@/lib/tile-designer/photoScale'
import { applyH, unitToQuad, type Pt } from './homography'
import Loupe from './Loupe'

const T = COPY.photo

/** A known length on the wall: its two ends in photo pixels, and what the visitor typed. */
export type KnownMark = { a: Pt; b: Pt; mm: number }

/** Where the two ends start: level, across the middle of the wall, at the length the current size gives them. */
export function startMark(quad: Pt[], widthMm: number, dim: { w: number; h: number }): KnownMark | null {
  const H = unitToQuad(quad)
  if (!H) return null
  const inside = (p: Pt): Pt => [Math.min(dim.w, Math.max(0, p[0])), Math.min(dim.h, Math.max(0, p[1]))]
  return { a: inside(applyH(H, 0.35, 0.5)), b: inside(applyH(H, 0.65, 0.5)), mm: Math.min(markLimits.max, Math.max(markLimits.min, Math.round(widthMm * 0.3))) }
}

type MarksProps = {
  mark: KnownMark
  dim: { w: number; h: number }
  photo: HTMLCanvasElement | null
  toPhoto: (e: { clientX: number; clientY: number }) => Pt
  onChange: (mark: KnownMark) => void
}

/** The two ends on the photo, joined by a line. Drag them, or use the arrow keys. */
export function KnownLengthMarks({ mark, dim, photo, toPhoto, onChange }: MarksProps) {
  const drag = useRef<Pt | null>(null)
  const [held, setHeld] = useState<'a' | 'b' | null>(null)
  const move = (end: 'a' | 'b', p: Pt) => onChange({ ...mark, [end]: [Math.min(dim.w, Math.max(0, p[0])), Math.min(dim.h, Math.max(0, p[1]))] })
  const down = (end: 'a' | 'b') => (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = toPhoto(e)
    drag.current = [mark[end][0] - p[0], mark[end][1] - p[1]]
    setHeld(end)
  }
  const onKey = (end: 'a' | 'b') => (e: KeyboardEvent) => {
    const unit = Math.max(dim.w, dim.h) * (e.shiftKey ? 0.02 : 0.002)
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, Pt>)[e.key]
    if (!d) return
    e.preventDefault()
    setHeld(end)
    move(end, [mark[end][0] + d[0] * unit, mark[end][1] + d[1] * unit])
  }
  const release = () => { drag.current = null; setHeld(null) }
  return (
    <>
      <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" viewBox={`0 0 ${dim.w} ${dim.h}`} preserveAspectRatio="none" aria-hidden="true">
        {[['#1a1714', 5], ['#f5f1e8', 2.5]].map(([stroke, width]) => (
          <line key={stroke} x1={mark.a[0]} y1={mark.a[1]} x2={mark.b[0]} y2={mark.b[1]} stroke={stroke as string} strokeWidth={width} strokeDasharray="7 5" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      {(['a', 'b'] as const).map((end) => (
        <button key={end} type="button" className="td-handle td-known-end" aria-label={`${end === 'a' ? T.knownStart : T.knownEnd}. ${T.cornerHelp}`}
          style={{ left: `${(100 * mark[end][0]) / dim.w}%`, top: `${(100 * mark[end][1]) / dim.h}%`, touchAction: 'none' }}
          onPointerDown={down(end)} onPointerUp={release} onPointerCancel={release} onBlur={() => setHeld(null)} onKeyDown={onKey(end)}
          onPointerMove={(e) => { if (!drag.current) return; const p = toPhoto(e); move(end, [p[0] + drag.current[0], p[1] + drag.current[1]]) }}>
          <span aria-hidden="true" />
        </button>
      ))}
      {held && <Loupe source={photo} x={mark[held][0]} y={mark[held][1]} photoW={dim.w} photoH={dim.h} />}
    </>
  )
}

/** The switch, and the length itself once it is on. `usable` is false when the two ends give no size. */
export function KnownLengthField({ mark, usable, start, stop, setMm }: { mark: KnownMark | null; usable: boolean; start: () => void; stop: () => void; setMm: (mm: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  if (!mark) return <button type="button" className="td-ghost td-known-on" onClick={start}>{T.known}</button>
  const { min, max } = markLimits, value = Number(draft)
  const invalid = draft !== null && (!Number.isInteger(value) || value < min || value > max)
  return (
    <div className="td-pt-width td-known">
      <p className="td-note" id="photo-known-help">{T.knownHint}</p>
      <div>
        <label className="td-pt-label" htmlFor="photo-known">{T.knownLabel}</label>
        <div className="td-stepper-ctl">
          <input id="photo-known" type="number" inputMode="numeric" min={min} max={max} aria-describedby="photo-known-help" aria-invalid={invalid}
            value={draft ?? mark.mm} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setDraft(e.currentTarget.value)}
            onBlur={() => { if (draft !== null && !invalid) setMm(value); setDraft(null) }}
            onKeyDown={(e) => { if (e.key === 'Escape') setDraft(null); if (e.key === 'Enter') { e.preventDefault(); if (!invalid) e.currentTarget.blur() } }} />
        </div>
      </div>
      <button type="button" className="td-ghost" onClick={stop}>{T.knownOff}</button>
      {invalid && <p className="td-note" role="alert">{min} to {max} mm</p>}
      {!usable && <p className="td-note" role="alert">{T.knownBad}</p>}
    </div>
  )
}
