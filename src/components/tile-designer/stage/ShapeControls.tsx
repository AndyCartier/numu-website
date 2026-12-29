import { COPY, fill } from '@/lib/tile-designer/copy'
import { STAGE_COPY as words } from '@/lib/tile-designer/copyRound2'
import { FAMILIES, controlsFor, defaultControls, getFamily } from '@/lib/tile-designer/families'
import { MOULD, clampBorderMm } from '@/lib/tile-designer/limits'
import { controlStops } from '@/lib/tile-designer/steps'
import type { FamilyId, ShapeSpec, SizeSpec, TileDesign } from '@/lib/tile-designer/types'
import { Chips, FamilyGlyph, FeelSlider } from '../controls'

type Props = {
  shape: TileDesign['shape']
  setShape: (p: Partial<ShapeSpec>) => void
}

export function ShapeControls({ shape, size, setShape, setControl }: Props & {
  size: SizeSpec
  setControl: (id: FamilyId, key: string, value: number) => void
}) {
  const fam = getFamily(shape.primary)
  const second = shape.secondary && getFamily(shape.secondary)
  const sliders = (id: FamilyId) => {
    const values = controlsFor(shape, id)
    return getFamily(id).controls.map(c => {
      const stops = controlStops(shape, id, c.key, size)
      // One stop means this tile leaves no choice.
      return stops === 1 ? null : (
        <FeelSlider key={c.key} label={c.label} left={c.left} right={c.right} stops={stops} value={values[c.key]} onChange={v => setControl(id, c.key, v)} />
      )
    })
  }
  return (
    <>
      <h2>{COPY.shape.family}</h2>
      <div className="td-families" role="group" aria-label={COPY.shape.family}>
        {FAMILIES.map(f => (
          <button key={f.id} type="button" className="td-family" aria-pressed={f.id === shape.primary}
            onClick={() => setShape({ primary: f.id, secondary: shape.secondary === f.id ? null : shape.secondary })}>
            <FamilyGlyph id={f.id} />
            {f.name}
          </button>
        ))}
      </div>
      <p className="td-description" aria-live="polite">{fam.blurb}</p>
      <Chips label={COPY.shape.presets} actions value={-1 as number}
        options={fam.presets.map((p, i) => ({ value: i, label: p.name }))}
        onChange={i => setShape({ controls: { ...shape.controls, [fam.id]: { ...defaultControls(fam.id), ...fam.presets[i].controls } } })} />
      <div className="td-adjustments">
        <details>
          <summary>{fill(words.adjust, { name: fam.name })}</summary>
          <div className="td-adjust-body">{sliders(fam.id)}</div>
        </details>
        <details>
          <summary>{COPY.shape.blendWith}{second && <span>{second.name}</span>}</summary>
          <div className="td-adjust-body">
            <Chips<FamilyId | 'none'> name={COPY.shape.blendWith} small value={shape.secondary ?? 'none'}
              options={[{ value: 'none' as const, label: COPY.shape.none }, ...FAMILIES.filter(f => f.id !== shape.primary).map(f => ({ value: f.id, label: f.name }))]}
              onChange={v => setShape(v === 'none' ? { secondary: null } : { secondary: v, blend: shape.secondary ? shape.blend : 0.5 })} />
            {second && (
              <>
                <Chips small name={COPY.shape.blendModeName} value={shape.blendMode} onChange={v => setShape({ blendMode: v })}
                  options={[{ value: 'fade', label: COPY.shape.blendFade }, { value: 'layer', label: COPY.shape.blendLayer }]} />
                <FeelSlider label={COPY.shape.blendAmount} left={fam.name} right={second.name} value={shape.blend} onChange={v => setShape({ blend: v })} />
                <div className="td-adjust-body" role="group" aria-label={second.name}>{sliders(second.id)}</div>
              </>
            )}
          </div>
        </details>
      </div>
      {(fam.organic || second?.organic) && (
        <button type="button" className="td-ghost td-vary" onClick={() => setShape({ seed: Math.floor(Math.random() * 1e9) })} title={COPY.shape.varyHint}>{COPY.shape.vary}</button>
      )}
    </>
  )
}

export function ReliefControls({ shape, setShape }: Props) {
  return (
    <>
      <h2>{words.reliefTitle}</h2>
      <p className="td-description">{words.reliefNote}</p>
      <FeelSlider {...COPY.shape.depth} value={shape.depth} onChange={depth => setShape({ depth })} />
      <FeelSlider {...COPY.shape.softness} value={shape.softness} onChange={softness => setShape({ softness })} />
    </>
  )
}

export function BorderControls({ shape: { borderMm }, setShape }: Props) {
  const mm = (n: number) => fill(words.millimetres, { n })
  return (
    <>
      <h2>{words.borderTitle}</h2>
      <p className="td-description">{words.borderNote}</p>
      <Chips name={words.borderTitle} value={borderMm === 0 ? 0 : 1}
        options={[{ value: 0, label: words.flush }, { value: 1, label: words.framed }]}
        onChange={mode => setShape({ borderMm: mode ? borderMm || MOULD.borderMm : 0 })} />
      {borderMm > 0 && <div className="td-slider td-border">
        <label className="td-slider-label" htmlFor="td-border">{words.borderWidth}<span aria-hidden="true">{mm(borderMm)}</span></label>
        <input id="td-border" type="range" min={0.5} max={MOULD.borderMm} step={0.5} value={borderMm} aria-valuetext={mm(borderMm)}
          style={{ ['--td-fill' as string]: `${100 * (borderMm - 0.5) / (MOULD.borderMm - 0.5)}%` }}
          onChange={e => setShape({ borderMm: clampBorderMm(e.currentTarget.valueAsNumber) })} />
        <div className="td-slider-ends" aria-hidden="true"><span>{mm(0.5)}</span><span>{mm(MOULD.borderMm)}</span></div>
      </div>}
    </>
  )
}
