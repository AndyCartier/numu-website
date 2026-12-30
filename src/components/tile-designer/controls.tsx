'use client'

import { useId, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { normSize } from '@/lib/tile-designer/outline'
import { cellAtPoint, tileCentreKey } from '@/lib/tile-designer/layout'
import type { FamilyId, FinishId, SizeSpec, WallCell, WallLayout } from '@/lib/tile-designer/types'

export function sliderValue(raw: number, stops?: number | null) {
  const last = stops && stops > 1 ? stops - 1 : 0
  // Match the discrete rung used by the tile engine.
  const value = last ? Math.min(last, Math.max(0, Math.floor(raw * (last + 1) + 1e-9))) / last : raw
  const display = last ? `${Math.round(value * last) + 1} / ${last + 1}` : `${Math.round(value * 100)}%`
  return { last, value, display }
}

/** A 0..1 slider with a feel word at each end. With stops, it moves in that many whole steps. */
export function FeelSlider({ label, left, right, value: raw, stops = null, onChange }: {
  label: string; left: string; right: string; value: number; stops?: number | null; onChange: (v: number) => void
}) {
  const id = useId()
  const { last, value, display } = sliderValue(raw, stops)
  return (
    <div className="td-slider">
      <label htmlFor={id} className="td-slider-label">{label}<span aria-hidden="true">{display}</span></label>
      <input
        id={id}
        type="range"
        min={0}
        max={last || 1}
        step={last ? 1 : 0.01}
        value={last ? Math.round(value * last) : value}
        aria-valuetext={last ? `${Math.round(value * last) + 1} / ${last + 1}` : `${display}, ${value < 0.2 ? left : value < 0.4 ? `Toward ${left.toLowerCase()}` : value <= 0.6 ? 'Middle' : value <= 0.8 ? `Toward ${right.toLowerCase()}` : right}`}
        onChange={e => onChange(Number(e.target.value) / (last || 1))}
        style={{ ['--td-fill' as string]: `${Math.round(value * 100)}%` }}
      />
      {last > 0 && <div className="td-stops" aria-hidden="true">{Array.from({ length: last + 1 }, (_, i) => <i key={i} />)}</div>}
      <div className="td-slider-ends" aria-hidden="true"><span>{left}</span><span>{right}</span></div>
    </div>
  )
}

/** A row of single-choice buttons. */
export function Chips<T extends string | number>({ label, name, options, value, onChange, small, actions }: {
  label?: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; small?: boolean
  /** The group's name when no visible label is shown. */
  name?: string
  /** One-off actions (a preset to start from), not a choice that stays: plain buttons in the tab order. */
  actions?: boolean
}) {
  // One tab stop per group; arrow keys move the choice, as a radio group should.
  const current = options.findIndex(o => o.value === value)
  const tabStop = current >= 0 ? current : 0
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl'
    const fwd = e.key === 'ArrowDown' || e.key === (rtl ? 'ArrowLeft' : 'ArrowRight')
    const back = e.key === 'ArrowUp' || e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')
    if (!fwd && !back) return
    e.preventDefault()
    const next = (i + (fwd ? 1 : -1) + options.length) % options.length
    onChange(options[next].value)
    const sibs = e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
    sibs?.[next]?.focus()
  }
  if (actions) {
    return (
      <div className="td-chips-wrap">
        {label && <p className="td-sub">{label}</p>}
        <div className={`td-chips${small ? ' td-chips-small' : ''}`} role="group" aria-label={label ?? name}>
          {options.map(o => <button key={String(o.value)} type="button" className="td-chip" onClick={() => onChange(o.value)}>{o.label}</button>)}
        </div>
      </div>
    )
  }
  return (
    <div className="td-chips-wrap">
      {label && <p className="td-sub">{label}</p>}
      <div className={`td-chips${small ? ' td-chips-small' : ''}`} role="radiogroup" aria-label={label ?? name}>
        {options.map((o, i) => (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            tabIndex={i === tabStop ? 0 : -1}
            className={`td-chip${o.value === value ? ' is-on' : ''}`}
            onClick={() => onChange(o.value)}
            onKeyDown={e => onKey(e, i)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Simple line drawings, one per family, for the shape picker. */
export function FamilyGlyph({ id }: { id: FamilyId }) {
  const s = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' as const }
  return (
    <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
      <rect x="3" y="3" width="34" height="34" rx="2" {...s} opacity={0.35} />
      {id === 'pillow' && (<><ellipse cx="20" cy="20" rx="12" ry="12" {...s} /><ellipse cx="20" cy="20" rx="6" ry="6" {...s} opacity={0.6} /></>)}
      {id === 'fluted' && [10, 15, 20, 25, 30].map(x => <line key={x} x1={x} y1="7" x2={x} y2="33" {...s} />)}
      {id === 'terrace' && (<><rect x="8" y="9" width="24" height="22" rx="7" {...s} /><rect x="13" y="13" width="15" height="13" rx="5" {...s} /><rect x="17" y="16" width="7" height="6" rx="3" {...s} /></>)}
      {id === 'cell' && [[13, 13], [26, 12], [12, 27], [25, 26], [20, 20]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r={id === 'cell' ? 5 : 4} {...s} />)}
      {id === 'coffer' && [9, 21].flatMap(x => [9, 21].map(y => <rect key={`${x}${y}`} x={x} y={y} width="10" height="10" rx="1.5" {...s} />))}
      {id === 'voronoi' && <path {...s} strokeLinejoin="round" d="M7 15Q7 11 11 10L17 8Q20 8 21 12L22 16Q22 19 18 21L13 22Q7 22 7 15ZM23 10Q31 6 33 14Q34 19 29 20L24 18ZM9 24L16 23Q20 24 20 29Q20 33 14 33Q7 33 9 24ZM20 22L24 20L31 22Q35 25 31 30Q28 34 23 32Z" />}
      {id === 'quarter' && [7, 13, 19, 25].map(r => <path key={r} d={`M7 ${33 - r} A${r} ${r} 0 0 1 ${7 + r} 33`} {...s} />)}
      {id === 'arc' && [9, 17, 25, 33].map(y => <path key={y} d={`M5 ${y} A7.5 7.5 0 0 1 20 ${y} A7.5 7.5 0 0 1 35 ${y}`} {...s} />)}
      {id === 'labyrinth' && <path {...s} d="M7 25V14a6 6 0 0 1 12 0v11a3 3 0 0 0 6 0V13a4 4 0 0 1 8 0v7M13 14v11a9 9 0 0 0 18 0" />}
      {id === 'weave' && [10, 20, 30].map(x => <path key={x} {...s} d={x === 20 ? 'M20 6v10m0 8v10M6 20h8m12 0h8' : `M${x} 15v10M15 ${x}h10`} strokeWidth="4" />)}
      {id === 'whirl' && [0, 60, 120, 180, 240, 300].map(a => <path key={a} {...s} transform={`rotate(${a} 20 20)`} d="M18 18Q9 16 15 7" />)}
      {id === 'drops' && [4, 8, 12].map(r => <circle key={r} {...s} cx="19" cy="21" r={r} />)}
      {id === 'grain' && [8, 13, 18, 23, 28].map(x => <path key={x} {...s} d={`M${x} 7c9 12 -5 14 0 26`} />)}
      {id === 'craters' && <><circle {...s} cx="15" cy="16" r="8" /><circle {...s} cx="27" cy="26" r="6" /><circle {...s} cx="29" cy="11" r="3" /><circle {...s} cx="12" cy="30" r="3" /></>}
      {id === 'dunes' && [12, 20, 28].map(y => <path key={y} {...s} d={`M6 ${y}c10 -12 18 12 28 0`} />)}
      {id === 'dots' && [9, 20, 31].map((x, i) => <circle key={x} {...s} cx={x} cy="20" r={2 + i * 1.5} />)}
      {id === 'bricks' && <path {...s} d="M6 8h28v24H6zM6 16h28M6 24h28M20 8v8m0 8v8M13 16v8m14 -8v8" />}
      {id === 'herringbone' && [7, 15, 23].map(y => <path key={y} {...s} d={`M7 ${y + 10}l13 -10 13 10`} />)}
      {id === 'river' && <path {...s} d="M20 5C52 20 -12 20 20 35" />}
      {id === 'petals' && [0, 60, 120, 180, 240, 300].map(a => <ellipse key={a} {...s} transform={`rotate(${a} 20 20)`} cx="20" cy="10" rx="3" ry="5" />)}
      {id === 'pebbles' && <><circle {...s} cx="13" cy="14" r="6" /><circle {...s} cx="26" cy="24" r="8" /><circle {...s} cx="11" cy="28" r="3" /></>}
      {id === 'rings' && [14, 26].map(x => <circle key={x} {...s} cx={x} cy="20" r="9" />)}
      {id === 'blocks' && [8, 21].map(x => <rect key={x} {...s} x={x} y={x - 1} width="12" height="12" rx="3" transform="rotate(-12 20 20)" />)}
      {id === 'crosses' && <path {...s} transform="rotate(27 20 20)" d="M6 20h28M20 6v28" />}
    </svg>
  )
}

/**
 * Each finish's average colour as the renderer draws it: the mean sRGB of the swatch crops (finishCrops.ts) of the
 * default Fluted tile. The wall map uses these, and a dot shows one until its crop arrives.
 */
const SWATCH: Record<FinishId, string> = { ivory: '#d4cdbd', rust: '#d9b083', dark: '#6a3d28' }

/**
 * The neighbouring tile in an arrow direction, or null at the wall's edge. Across: the next column, same row when it
 * exists (staggered hexagon columns), else the nearest in height. Up and down: the next row in the same column.
 */
function stepCell(cells: WallCell[], from: WallCell, dx: number, dy: number): WallCell | null {
  let best: WallCell | null = null
  let bestD = Infinity
  for (const c of cells) {
    const ok = dx ? c.col === from.col + dx : c.col === from.col && c.row === from.row + dy
    if (!ok) continue
    const d = dx ? (c.row === from.row ? -1 : Math.abs(c.y - from.y)) : 0
    if (d < bestD) { bestD = d; best = c }
  }
  return best
}

/**
 * The whole wall drawn small, one shape per tile in its tone. It is the keyboard way to set single tiles:
 * arrow keys pick a tile, Enter or Space changes its tone. A click or tap on a tile here does the same.
 */
export function WallMap({ layout, size, finishes, label, hint, say, onChange }: {
  layout: WallLayout; size: SizeSpec; finishes: Record<string, FinishId>; label: string; hint: string
  say: (cell: WallCell, finish: FinishId) => string; onChange: (cell: WallCell) => void
}) {
  const hintId = useId()
  const [pick, setPick] = useState<string | null>(null)
  const [focused, setFocused] = useState(false)
  // What the status line says: after a move, the tile reached; after a change, that tile in its new tone (read live).
  const [spoken, setSpoken] = useState<{ changed: boolean; text: string }>({ changed: false, text: '' })
  const s = normSize(size)
  const W = layout.wallWidthMm
  const H = layout.wallHeightMm
  const byKey = new Map(layout.cells.map(c => [tileCentreKey(c.col, c.row), c]))
  // Start in the middle of the wall; a picked tile that no longer exists (new size or wall) falls back there too.
  const middle = cellAtPoint(layout, s, W / 2, H / 2) ?? layout.cells[0]
  const active = (pick && byKey.get(pick)) || middle
  const toneOf = (c: WallCell) => finishes[tileCentreKey(c.col, c.row)] ?? 'ivory'
  const hex = s.outline === 'hexagon'
  const R = s.widthMm / Math.sqrt(3)
  const shape = (c: WallCell, extra: Record<string, unknown>, key = tileCentreKey(c.col, c.row)) => hex
    ? <polygon key={key} points={[0, 1, 2, 3, 4, 5].map(i => `${c.x + R * Math.cos(i * Math.PI / 3)},${H - c.y + R * Math.sin(i * Math.PI / 3)}`).join(' ')} {...extra} />
    : <rect key={key} x={c.x - s.widthMm / 2} y={H - c.y - s.heightMm / 2} width={s.widthMm} height={s.heightMm} {...extra} />
  const change = (c: WallCell) => {
    onChange(c)
    setPick(tileCentreKey(c.col, c.row))
    setSpoken({ changed: true, text: '' })
  }
  const onKeyDown = (e: KeyboardEvent<SVGSVGElement>) => {
    if (!active) return
    const dir = ({ ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[e.key]
    if (dir) {
      e.preventDefault()
      const next = stepCell(layout.cells, active, dir[0], dir[1])
      if (next) { setPick(tileCentreKey(next.col, next.row)); setSpoken({ changed: false, text: say(next, toneOf(next)) }) }
      return
    }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); change(active) }
  }
  const onClick = (e: ReactMouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    if (!r.width || !r.height) return
    // The SVG keeps the wall's proportions inside its box (xMidYMid meet): find the drawn area first.
    const k = Math.min(r.width / W, r.height / H)
    const x = (e.clientX - r.left - (r.width - W * k) / 2) / k
    const y = H - (e.clientY - r.top - (r.height - H * k) / 2) / k
    const c = cellAtPoint(layout, s, x, y)
    if (c) change(c)
  }
  if (!active) return null
  return (
    <div className="td-wallmap">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{ ['--td-map-ar' as string]: W / H }}
        role="application"
        tabIndex={0}
        aria-label={label}
        aria-describedby={hintId}
        onKeyDown={onKeyDown}
        onClick={onClick}
        onFocus={() => { setFocused(true); setSpoken({ changed: false, text: say(active, toneOf(active)) }) }}
        onBlur={() => setFocused(false)}
      >
        <defs><clipPath id={`${hintId}-c`}><rect width={W} height={H} /></clipPath></defs>
        <g clipPath={`url(#${hintId}-c)`}>
          <rect width={W} height={H} className="td-wallmap-joint" />
          {layout.cells.map(c => shape(c, { fill: SWATCH[toneOf(c)] }))}
          {/* Dark under light, so the picked tile shows on every tone. */}
          {focused && shape(active, { className: 'td-wallmap-pick-under', fill: 'none', vectorEffect: 'non-scaling-stroke' }, 'pick-under')}
          {focused && shape(active, { className: 'td-wallmap-pick', fill: 'none', vectorEffect: 'non-scaling-stroke' }, 'pick')}
        </g>
      </svg>
      <span id={hintId} className={focused ? 'td-note td-note-small td-wallmap-hint' : 'td-vh'}>{hint}</span>
      <span className="td-vh" role="status">{spoken.changed ? say(active, toneOf(active)) : spoken.text}</span>
    </div>
  )
}

/**
 * One finish to pick. `image` is a crop of a rendered tile in this finish (finishCrops.ts); until it arrives, or
 * without WebGL, the dot shows the finish's average colour.
 */
export function FinishSwatch({ finish, on, label, note, image, onClick }: {
  finish: FinishId; on: boolean; label: string; note?: string; image?: string; onClick: () => void
}) {
  return (
    <button type="button" className={`td-swatch${on ? ' is-on' : ''}`} aria-pressed={on} onClick={onClick}>
      <span className="td-swatch-dot" aria-hidden="true" data-crop={image ? '1' : undefined}
        style={{ backgroundColor: SWATCH[finish], backgroundImage: image ? `url("${image}")` : undefined, backgroundSize: 'cover', backgroundPosition: 'center' }} />
      <span className="td-swatch-text"><strong>{label}</strong>{note && <span>{note}</span>}</span>
    </button>
  )
}
