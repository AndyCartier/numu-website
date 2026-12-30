import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { DRAW_COPY as words } from '@/lib/tile-designer/copyRound2'
import { exampleDrawing } from '@/lib/tile-designer/drawing/example'
import { drawingAtSize, fitDrawing } from '@/lib/tile-designer/drawing/fit'
import { sanitizeDrawing } from '@/lib/tile-designer/drawing/share'
import type { Drawing, DrawStroke, Heightfield, SizeSpec } from '@/lib/tile-designer/types'
import { useTileTracker } from '../TileAnalytics'
import { DrawCanvas, DrawingPicture } from './DrawCanvas'
import './draw.css'

const empty: Drawing = { symmetry: 'none', wrap: false, base: 0.25, strokes: [] }
const icons = {
  brush: 'M8 14 18 3q3-2 3 1L11 17M11 17q-1 5-9 4c4-2 0-7 6-7z',
  settings: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z',
  undo: 'M9 5 3 11l6 6M4 11h10q7 0 7 8',
  redo: 'M15 5l6 6-6 6M20 11H10q-7 0-7 8',
  clear: 'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15m-9 4v7m4-7v7',
}

function icon(id: keyof typeof icons) {
  return (
    <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={icons[id]} /></svg>
  )
}

type Props = {
  selected: boolean
  drawing?: Drawing
  field?: Heightfield
  size: SizeSpec
  choose: (value: Drawing) => void
  children: ReactNode
}

export function DrawEntry({ selected, drawing, size, choose, field, children, onClose }: Props & { onClose: () => void }) {
  const track = useTileTracker()
  const restoreAddress = useEffectEvent(onClose)
  const [open, setOpen] = useState(false)
  const value = useMemo(() => drawing && !selected ? drawingAtSize(drawing, size) : drawing ?? empty, [drawing, size, selected])
  const exists = selected || !!value.strokes.length
  const opener = useRef<HTMLButtonElement>(null)
  function edit() {
    if (!selected && exists) choose(value)
    window.history.pushState({ tileDrawing: true }, '')
    setOpen(true)
    track('tile_draw', 'opened')
  }
  useEffect(() => {
    if (!open) return
    const close = () => {
      restoreAddress()
      setOpen(false)
      track('tile_draw', 'done')
      requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }))
    }
    window.addEventListener('popstate', close)
    return () => window.removeEventListener('popstate', close)
  }, [open, track])

  return (
    <div className="td-draw-root"
      onPointerDownCapture={event => { event.currentTarget.dataset.pointer = 'true' }}
      onBlurCapture={event => {
        if (!open && !event.currentTarget.contains(event.relatedTarget)) delete event.currentTarget.dataset.pointer
      }}
      onKeyDownCapture={event => { delete event.currentTarget.dataset.pointer }}>
      <div className="td-draw-entry">
        {exists && (
          <button type="button" className="td-family" aria-pressed={selected} onClick={() => choose(value)}>
            <DrawingPicture drawing={value} field={field} size={size} />
            <span>{words.name}</span>
          </button>
        )}
        <button ref={opener} type="button" data-draw-open="" className="td-ghost" onClick={edit} aria-haspopup="dialog">
          {icon('brush')}{exists ? words.edit : words.open}
        </button>
      </div>
      {open && <DrawSheet drawing={value} size={size} field={field} choose={choose}>{children}</DrawSheet>}
    </div>
  )
}

function Range({ label, value, min = 0, max = 100, unit = '%', scale, change }: {
  label: string; value: number; min?: number; max?: number; unit?: string; scale?: string; change: (value: number) => void
}) {
  const text = scale ?? value + unit
  return (
    <label className="td-slider">
      <span className="td-slider-label">{label}<span aria-hidden="true">{text}</span></span>
      <input type="range" min={min} max={max} value={value} aria-label={label} aria-valuetext={value + unit}
        style={{ '--td-fill': ((value - min) * 100 / (max - min)) + '%' } as CSSProperties}
        onChange={event => change(event.currentTarget.valueAsNumber)} />
    </label>
  )
}

type SheetProps = Omit<Props, 'selected' | 'drawing'> & { drawing: Drawing }

function DrawSheet({ drawing, choose, size, field, children }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [past, setPast] = useState<Drawing[]>([])
  const [future, setFuture] = useState<Drawing[]>([])
  const [full, setFull] = useState(false)
  const [settings, setSettings] = useState(false)
  const [see, setSee] = useState(false)
  const [wide, setWide] = useState(false)
  const [brush, setBrush] = useState<Omit<DrawStroke, 'pts'>>({ mode: 'raise', profile: 'dome', widthMm: 60, height: 0.7, soft: 0.8 })
  const marked = !!drawing.strokes.length

  useLayoutEffect(() => {
    const sheet = dialog.current!
    const top = window.scrollY
    sheet.showModal()
    window.scrollTo({ top, behavior: 'instant' })
    const media = matchMedia('(min-width: 1200px) and (min-height: 580px)')
    const update = () => { setWide(media.matches); setSee(false) }
    update()
    media.addEventListener('change', update)
    return () => {
      media.removeEventListener('change', update)
      sheet.close()
      window.scrollTo({ top, behavior: 'instant' })
    }
  }, [])

  function change(next: Drawing) {
    if (!sanitizeDrawing(next, size)) { setFull(true); return false }
    setPast([...past.slice(-99), drawing])
    setFuture([])
    setFull(false)
    choose(next)
    return true
  }

  function travel(redo: boolean) {
    const source = redo ? future : past
    const next = source.at(-1)
    if (!next) return
    setPast(redo ? [...past.slice(-99), drawing] : past.slice(0, -1))
    setFuture(redo ? future.slice(0, -1) : [...future, drawing])
    setFull(false)
    setSee(false)
    choose(next)
  }

  const actions = (
    <div className="td-draw-actions">
      {full && <span role="alert">{words.full}</span>}
      {marked
        ? <button type="button" onClick={() => change(fitDrawing(drawing, size))}>{words.fit}</button>
        : <button type="button" onClick={() => change(fitDrawing(exampleDrawing, size))}>{words.example}</button>}
    </div>
  )
  const closing = useRef(false)
  const done = () => {
    if (closing.current) return
    closing.current = true
    window.history.back()
  }
  return (
    <dialog ref={dialog} className="td-draw" aria-label={words.open}
      onCancel={event => { event.preventDefault(); done() }}
      onKeyDown={event => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
          event.preventDefault()
          travel(event.shiftKey)
        }
      }}>
      <div className="td-draw-head">
        <h2>{words.open}</h2>
        {!wide && <button type="button" className="td-ghost" style={{ visibility: marked ? 'visible' : 'hidden' }} onClick={() => setSee(!see)}>{see ? words.back : words.see}</button>}
        <button type="button" className="td-primary" onClick={done}>{words.done}</button>
      </div>
      <div className="td-draw-stage">
        {!see && <DrawCanvas size={size} brush={brush} drawing={drawing} field={field} change={change} />}
        {(wide || see) && <div className="td-draw-side">
          {marked && <div className="td-draw-model" role="img" aria-label={words.name}>{children}</div>}
          {wide && actions}
        </div>}
      </div>
      {!see && <>
        {!wide && actions}
        <div className="td-draw-bar" data-open={settings}>
          <div className="td-draw-tools">
            {(['raise', 'carve', 'erase'] as const).map(mode => (
              <button type="button" key={mode} data-draw-tool={mode} aria-pressed={mode === brush.mode}
                onClick={() => setBrush({ ...brush, mode })}>{words.tools[mode]}</button>
            ))}
            <button type="button" className="td-draw-settings" aria-label={words.settings} title={words.settings}
              aria-expanded={settings} onClick={() => setSettings(!settings)}>{icon('settings')}</button>
            {(['undo', 'redo', 'clear'] as const).map(action => (
              <button type="button" key={action} aria-label={words[action]} title={words[action]}
                disabled={action === 'clear' ? !marked : !(action === 'redo' ? future : past).length}
                onClick={() => action === 'clear' ? change({ ...drawing, strokes: [] }) : travel(action === 'redo')}>
                {icon(action)}<span>{words[action]}</span>
              </button>
            ))}
          </div>
          <div className="td-draw-controls">
            <div className="td-draw-ranges">
              <Range label={words.width} min={30} max={120} value={brush.widthMm} unit=" mm" change={widthMm => setBrush({ ...brush, widthMm })} />
              <Range label={words.height} value={Math.round(brush.height * 100)} change={v => setBrush({ ...brush, height: v / 100 })} />
              <Range label={words.edge} scale={words.edgeScale} value={Math.round((1 - brush.soft) * 100)} unit={'% ' + words.crisp}
                change={v => setBrush({ ...brush, soft: (100 - v) / 100 })} />
            </div>
            <div className="td-draw-copies">
              <div className="td-draw-symmetry" role="group" aria-label={words.symmetry}>
                <span>{words.symmetry}</span>
                {(['none', 'mirror', 'four', 'six'] as const).map(symmetry => (
                  <button type="button" key={symmetry} aria-pressed={drawing.symmetry === symmetry}
                    onClick={() => drawing.symmetry !== symmetry && change({ ...drawing, symmetry })}>
                    {words.copies[symmetry]}
                  </button>
                ))}
              </div>
              <label className="td-check"><input type="checkbox" role="switch" checked={drawing.wrap}
                onChange={event => change({ ...drawing, wrap: event.target.checked })} />{words.wrap}</label>
            </div>
          </div>
        </div>
      </>}
    </dialog>
  )
}
