import { useId, useState } from 'react'
import { COPY, fill } from '@/lib/tile-designer/copy'
import { STAGE_COPY as words } from '@/lib/tile-designer/copyRound2'
import { SIZE, SIZE_PRESETS } from '@/lib/tile-designer/limits'
import { fitWall } from '@/lib/tile-designer/layout'
import type { OutlineId, SizeSpec } from '@/lib/tile-designer/types'
import { Chips } from '../controls'

type Props = {
  size: SizeSpec
  jointMm: number
  dimensions: readonly [number, number]
  autoFit: boolean
  change: (size: SizeSpec, dimensions: readonly [number, number], autoFit: boolean, gap: number) => void
}

const snap = (mm: number) => Math.min(SIZE.maxMm, Math.max(SIZE.minMm, Math.round(mm / SIZE.stepMm) * SIZE.stepMm))
const mm = (value: number) => fill(words.millimetres, { n: Number(value.toFixed(3)) })

export default function SizeControls({ size, dimensions, jointMm, autoFit, change }: Props) {
  const [w, h] = dimensions
  const [editing, setEditing] = useState<{ index: number; value: string } | null>(null)
  const { outline, widthMm, heightMm } = size
  const fit = fitWall(size, w, h, jointMm, autoFit ? 'fit' : 'margin')
  const presets = SIZE_PRESETS.filter(p => p.outline === outline)
  const setSize = (patch: Partial<SizeSpec>) => change({ ...size, ...patch }, dimensions, autoFit, jointMm)
  const setOutline = (outline: OutlineId) => {
    if (outline === size.outline) return
    if (outline !== 'rectangle') setSize({ outline, heightMm: widthMm })
    else setSize({ outline, widthMm: snap(widthMm * 1.5), heightMm: widthMm === SIZE.maxMm ? widthMm / 2 : widthMm })
  }
  const dimension = (label: string, index: 0 | 1, max: number) => (
    <label className="td-field">
      <span className="td-field-label">{label}</span>
      <input type="number" inputMode="numeric" min={1} max={max} className="td-input" value={editing?.index === index ? editing.value : dimensions[index]}
        onChange={e => {
          const el = e.currentTarget
          setEditing({ index, value: el.value })
          if (!el.validity.valid || !el.value) return
          change(size, index === 0 ? [el.valueAsNumber, h] : [w, el.valueAsNumber], autoFit, jointMm)
        }}
        onBlur={() => setEditing(null)} />
    </label>
  )
  return (
    <>
      <h2>{words.size}</h2>
      <Chips<OutlineId> label={COPY.size.outline} value={outline} onChange={setOutline}
        options={(['square', 'rectangle', 'hexagon'] as const).map(value => ({ value, label: COPY.size.outlines[value] }))} />
      <div className="td-group" role="group" aria-label={COPY.size.custom}>
        <Stepper label={outline === 'hexagon' ? COPY.size.across : COPY.size.width} value={widthMm}
          onChange={v => setSize(outline === 'rectangle' ? { widthMm: v } : { widthMm: v, heightMm: v })} />
        {outline === 'rectangle' && <Stepper label={COPY.size.height} value={heightMm} onChange={v => setSize({ heightMm: v })} />}
        <Chips small actions name={COPY.size.presets} value={-1}
          options={presets.map((p, value) => ({ value, label: p.label }))}
          onChange={i => setSize({ widthMm: presets[i].widthMm, heightMm: presets[i].heightMm })} />
      </div>
      <div className="td-slider td-border">
        <label className="td-slider-label" htmlFor="td-gap">{words.gap}<span aria-hidden="true">{mm(jointMm)}</span></label>
        <input id="td-gap" type="range" min={SIZE.jointMinMm} max={SIZE.jointMaxMm} step={Number.isInteger(jointMm) ? 1 : 'any'}
          value={jointMm} aria-valuetext={mm(jointMm)} style={{ ['--td-fill' as string]: `${100 * jointMm / SIZE.jointMaxMm}%` }}
          onChange={e => change(size, dimensions, false, Math.round(e.currentTarget.valueAsNumber))} />
        <div className="td-slider-ends" aria-hidden="true"><span>{mm(SIZE.jointMinMm)}</span><span>{mm(SIZE.jointMaxMm)}</span></div>
      </div>
      <div className="td-adjustments">
        <details>
          <summary>{words.wall}<span>{fill(words.wallSize, { w, h })}</span></summary>
          <div className="td-adjust-body td-form-pair">
            {dimension(words.wallWidth, 0, 12000)}
            {dimension(words.wallHeight, 1, 8000)}
          </div>
        </details>
        <label className="td-check">
          <input type="checkbox" checked={autoFit} aria-describedby="td-fit-note"
            onChange={e => change(size, dimensions, e.currentTarget.checked, jointMm)} />
          {words.fit}
        </label>
        <p className="td-note" id="td-fit-note">{words.fitNote}</p>
      </div>
      <p className="td-description" role="status">{fit.none ? words.none : fill(fit.tileCount === 1 ? words.one : words.count,
        { n: fit.tileCount, area: Number(fit.tiledAreaM2.toFixed(2)) })}</p>
      {fit.suggestedSizes.length ? (
        <Chips small actions label={words.exact} value={-1}
          options={fit.suggestedSizes.map((s, value) => ({ value, label: fill(COPY.stepValues.size, { w: s.widthMm, h: s.heightMm }) }))}
          onChange={i => setSize(fit.suggestedSizes[i])} />
      ) : <p className="td-note">{words.noExact}</p>}
      <p className="td-note">{COPY.size.bigger}</p>
    </>
  )
}

function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const id = useId()
  const name = { label: label.toLowerCase() }
  return (
    <div className="td-stepper" role="group" aria-labelledby={id}>
      <span className="td-slider-label" id={id}>{label}</span>
      <div className="td-stepper-ctl">
        <button type="button" aria-label={fill(words.smaller, name)} aria-disabled={value <= SIZE.minMm} onClick={() => { if (value > SIZE.minMm) onChange(snap(value - SIZE.stepMm)) }}>−</button>
        <output aria-labelledby={id}>{mm(value)}</output>
        <button type="button" aria-label={fill(words.larger, name)} aria-disabled={value >= SIZE.maxMm} onClick={() => { if (value < SIZE.maxMm) onChange(snap(value + SIZE.stepMm)) }}>+</button>
      </div>
    </div>
  )
}
