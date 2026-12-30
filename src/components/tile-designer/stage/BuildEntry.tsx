import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { changes, grids, initialRecipe, layers, ranges, shapes, spacingFor, starters, surprise, type Recipe, type Slider } from '@/lib/tile-designer/builder'
import { selectFamily } from '@/lib/tile-designer/families'
import { tileBounds } from '@/lib/tile-designer/outline'
import type { ShapeSpec, SizeSpec } from '@/lib/tile-designer/types'
import { buildPreview } from './buildPreview'
import { faceStyle } from './drawPicture'
import './draw.css'
import './build.css'

const steps = { where: 'Where', what: 'What', change: 'Change', second: 'Second layer' }
type Step = keyof typeof steps
const units = { spacing: ' mm', turn: '°', size: '%', height: ' mm', amount: '%' }
const label = (name: string) => name === 'max' ? 'Tallest wins' : name[0].toUpperCase() + name.slice(1)

function options(step: Step, r: Recipe) {
  switch (step) {
    case 'where': return grids.map(grid => ({ name: grid, active: r.grid === grid, next: { ...r, grid } }))
    case 'what': return shapes.map(shape => ({ name: shape, active: r.shape === shape, next: { ...r, shape } }))
    case 'second': return layers.map(second => ({ name: second, active: r.second === second, next: { ...r, second } }))
    case 'change': return changes.map(name => {
      const active = r.change.includes(name)
      const change = active ? r.change.filter(item => item !== name) : [...r.change.slice(-1), name]
      return { name, active, next: { ...r, change } }
    })
  }
}

type Props = {
  size: SizeSpec
  shape: ShapeSpec
  frameTouched: boolean
  recipe?: Recipe
  choose: (recipe: Recipe) => void
}

export function BuildEntry({ size, shape, frameTouched, recipe, choose }: Props) {
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  return (
    <div className="td-draw-entry">
      <button ref={opener} type="button" className="td-ghost" data-build-open="" aria-haspopup="dialog"
        onClick={() => {
          window.history.pushState({ tileBuilder: true }, '')
          setOpen(true)
        }}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="5" cy="5" r="3" /><circle cx="15" cy="15" r="3" /><path d="M12 2h6v6h-6zM2 12h6v6H2z" />
        </svg>
        {shape.primary === 'custom' ? 'Edit your pattern' : 'Your own pattern'}
      </button>
      {open && <BuildSheet size={size} shape={shape} frameTouched={frameTouched} recipe={recipe} choose={value => {
        choose(value)
        setOpen(false)
        requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }))
      }} />}
    </div>
  )
}

function BuildSheet({ size, shape, frameTouched, recipe, choose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const preview = useRef<ReturnType<typeof buildPreview> | null>(null)
  const [value, setValue] = useState(recipe ?? initialRecipe)
  const [past, setPast] = useState<Recipe[]>([])
  const [step, setStep] = useState<Step>('where')
  const choices = useMemo(() => options(step, value), [step, value])
  const close = useEffectEvent(() => choose(value))
  const closing = useRef(false)
  const gesture = useRef<'start' | 'moving' | null>(null)

  useLayoutEffect(() => {
    const sheet = dialog.current!
    const top = window.scrollY
    sheet.showModal()
    window.scrollTo({ top, behavior: 'instant' })
    const pop = () => close()
    window.addEventListener('popstate', pop)
    preview.current = buildPreview(sheet)
    return () => {
      window.removeEventListener('popstate', pop)
      preview.current?.stop()
      sheet.close()
      window.scrollTo({ top, behavior: 'instant' })
    }
  }, [])

  useEffect(() => {
    const source: ShapeSpec = { ...shape, ...selectFamily(shape, 'custom', frameTouched), reliefVersion: 5 }
    preview.current?.update({ size, shape: source, recipes: [value, ...choices.map(c => c.next)], final: true })
  }, [value, size, shape, choices, frameTouched])

  function done() {
    if (closing.current) return
    closing.current = true
    window.history.back()
  }
  function change(next: Recipe) {
    if (gesture.current !== 'moving') setPast(history => [...history.slice(-49), value])
    if (gesture.current) gesture.current = 'moving'
    setValue(next)
  }
  function undo() {
    const previous = past.at(-1)
    if (!previous) return
    setPast(past.slice(0, -1))
    setValue(previous)
  }
  function end() { gesture.current = null }

  const face = faceStyle(size)
  const { widthMm, heightMm } = tileBounds(size)
  const hex = size.outline === 'hexagon'
  return (
    <dialog ref={dialog} className="td-draw td-build" data-build="" aria-label="Your own pattern"
      onCancel={event => { event.preventDefault(); done() }}
      onKeyDown={event => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
          event.preventDefault()
          undo()
        }
      }}>
      <div className="td-draw-head">
        <h2>Your own pattern</h2>
        <button type="button" className="td-primary" data-build-done="" onClick={done}>Done</button>
      </div>
      <div className="td-build-body">
        <div className="td-build-wall" role="img" aria-label="Your pattern repeated on neighbouring tiles">
          <div style={{ aspectRatio: face.aspectRatio, width: 'min(60cqw, ' + 64 * widthMm / heightMm + 'cqh)' }}>
            {Array.from({ length: 9 }, (_, i) => {
              const x = i % 3 - 1, y = Math.floor(i / 3) - 1
              return <canvas key={i} data-repeat="" style={{ ...face, left: x * (hex ? 75 : 100) + '%',
                top: (y + (hex ? x / 2 : 0)) * 100 + '%' }} />
            })}
          </div>
        </div>
        <div className="td-build-controls">
          <div className="td-build-actions">
            <select aria-label="Starting pattern" value="" onChange={event => {
              const starter = starters[event.target.value]
              if (starter) change(starter)
            }}>
              <option value="" disabled>Start with</option>
              {Object.keys(starters).map(name => <option key={name}>{name}</option>)}
            </select>
            <button type="button" className="td-ghost" data-build-surprise="" onClick={() => change(surprise())}>Surprise me</button>
            <button type="button" className="td-ghost" data-build-undo="" disabled={!past.length} onClick={undo}>Undo</button>
          </div>
          <div className="td-build-steps">
            {(Object.keys(steps) as Step[]).map(id => (
              <button type="button" key={id} data-build-step={id} aria-pressed={id === step} onClick={() => setStep(id)}>{steps[id]}</button>
            ))}
          </div>
          <div className="td-build-options">
            {choices.map(({ name, active, next }) => (
              <button type="button" key={name} data-build-option={name} aria-pressed={active}
                onClick={() => { if (!active || step === 'change') change(next) }}>
                <canvas aria-hidden="true" style={face} />
                {label(name)}
              </button>
            ))}
            {step === 'change' && <p>Pick up to two. Use Amount to vary them across the tile.</p>}
          </div>
          {(Object.keys(ranges) as Slider[]).map(key => {
            const [min, max] = ranges[key]
            const text = (key === 'spacing' ? Math.round(spacingFor(value, size)) : value[key]) + units[key]
            return (
              <label className="td-build-range" key={key}>
                {label(key)}
                <input type="range" min={min} max={max} step={1} value={value[key]} aria-label={label(key)} aria-valuetext={text}
                  style={{ '--td-fill': ((value[key] - min) * 100 / (max - min)) + '%' } as CSSProperties}
                  onPointerDown={event => {
                    event.currentTarget.setPointerCapture(event.pointerId)
                    gesture.current = 'start'
                  }}
                  onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} onBlur={end}
                  onKeyDown={event => {
                    if (!event.repeat && /^(Arrow|Page|Home|End)/.test(event.key)) gesture.current = 'start'
                  }}
                  onKeyUp={end}
                  onChange={event => change({ ...value, [key]: event.currentTarget.valueAsNumber })} />
                <span aria-hidden="true">{text}</span>
              </label>
            )
          })}
        </div>
      </div>
    </dialog>
  )
}
