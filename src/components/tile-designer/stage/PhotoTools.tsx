import { Options } from '../Options'
import { useState } from 'react'
import { COPY } from '@/lib/tile-designer/copy'
import { PHOTO_COPY as words, STAGE_COPY } from '@/lib/tile-designer/copyRound2'
import { limits, type Axis, type Measurement } from '@/lib/tile-designer/photoScale'
import { FeelSlider } from '../controls'

type LightProps = {
  warmth: number
  setWarmth: (value: number) => void
  overhead: boolean
  reset: () => void
}

export function PhotoLightTools({ warmth, setWarmth, overhead, reset }: LightProps) {
  return (
    <div className="td-photo-light">
      {overhead && <p role="status" className="td-note">{words.overhead}</p>}
      <FeelSlider label={words.warmth} left={words.cooler} right={words.warmer}
        value={(warmth + 1) / 2} onChange={value => setWarmth(value * 2 - 1)} />
      <button type="button" className="td-ghost" onClick={reset}>{words.match}</button>
    </div>
  )
}

const T = COPY.photo
const widths = [1000, 2000, 3000, 4000, 5000, 6000]

function Dimension({ axis, mm, apply }: { axis: Axis; mm: number; apply: (mm: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const { min, max } = limits[axis]
  const width = axis === 'width'
  const value = Number(draft)
  const invalid = draft !== null && (!Number.isInteger(value) || value < min || value > max)
  const step = (delta: number) => apply(Math.max(min, Math.min(max, mm + delta)))
  return (
    <div>
      <label className="td-pt-label" htmlFor={`photo-${axis}`}>{width ? words.width : words.height}</label>
      <div className="td-stepper-ctl">
        <button type="button" aria-label={width ? T.narrower : T.shorter} disabled={mm <= min} onClick={() => step(-100)}>&minus;</button>
        <input id={`photo-${axis}`} type="number" inputMode="numeric" min={min} max={max}
          aria-label={width ? STAGE_COPY.wallWidth : STAGE_COPY.wallHeight}
          aria-invalid={invalid} value={draft ?? mm} onFocus={e => e.currentTarget.select()}
          onChange={e => setDraft(e.currentTarget.value)}
          onBlur={() => {
            if (draft !== null && !invalid) apply(value)
            setDraft(null)
          }}
          onKeyDown={e => {
            if (e.key === 'Escape') setDraft(null)
            if (e.key === 'Enter') { e.preventDefault(); if (!invalid) e.currentTarget.blur() }
          }} />
        <button type="button" aria-label={width ? T.wider : T.taller} disabled={mm >= max} onClick={() => step(100)}>+</button>
      </div>
      {invalid && <p className="td-note" role="alert">{min} to {max} mm</p>}
    </div>
  )
}

type ScaleProps = {
  children: React.ReactNode
  open: boolean
  onOpen: (open: boolean) => void
  width: number
  height: number
  limited: boolean
  axis: Measurement['axis']
  apply: (measurement: Measurement) => void
}

export function PhotoScale({ width, height, limited, axis, apply, children, open, onOpen }: ScaleProps) {
  const both = axis === 'both'
  const setSide = (side: Axis, mm: number) =>
    apply(both ? { axis: 'both', width, height, [side]: mm } : { axis: side, mm })
  return (
    <div className="td-pt-width">
      <div className="td-pt-width-row">
        <Dimension axis="width" mm={width} apply={mm => setSide('width', mm)} />
        <Dimension axis="height" mm={height} apply={mm => setSide('height', mm)} />
      </div>
      <Options label="More size options" count={3} value={`${width} × ${height} mm`} open={open} onOpen={onOpen}>
        <div role="radiogroup" aria-label={words.width} className="td-chips td-chips-small td-pt-chips">
          {widths.map(mm => (
            <button key={mm} type="button" role="radio" aria-checked={width === mm} onClick={() => setSide('width', mm)}
              className={`td-chip${width === mm ? ' is-on' : ''}`}>{mm / 1000} m</button>
          ))}
        </div>
        <label className="td-check">
          <input type="checkbox" checked={both} onChange={() => apply(both ? { axis: 'width', mm: width } : { axis: 'both', width, height })} />
          {words.both}
        </label>
        {!both && <p className="td-note td-note-small" role="status">
          {limited ? words.range : axis === 'width' ? words.estimatedHeight : words.estimatedWidth}
        </p>}
        {children}
      </Options>
    </div>
  )
}
