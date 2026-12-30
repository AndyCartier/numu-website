import { useEffect, useRef, type KeyboardEvent } from 'react'
import { COPY } from '@/lib/tile-designer/copy'
import { getFamily } from '@/lib/tile-designer/families'
import { isNewFamily, type NewFamilyId } from '@/lib/tile-designer/patterns/ids'
import type { FamilyId } from '@/lib/tile-designer/types'
import { FamilyGlyph } from '../controls'

const groups = [
  { label: 'Calm', ids: ['pillow', 'terrace', 'dunes', 'drops', 'whirl', 'petals'] },
  { label: 'Lines', ids: ['fluted', 'arc', 'quarter', 'grain', 'river', 'labyrinth'] },
  { label: 'Cells', ids: ['cell', 'voronoi', 'craters', 'dots', 'pebbles', 'coffer'] },
  { label: 'Woven and built', ids: ['weave', 'bricks', 'herringbone', 'rings', 'blocks', 'crosses'] },
] satisfies { label: string; ids: FamilyId[] }[]

const pictures = new Map<NewFamilyId, ImageData>()

function fillPictures(root: HTMLElement) {
  const queue = Array.from(root.querySelectorAll('canvas'))
  let worker: Worker | undefined
  let cancel: (() => void) | undefined

  function next() {
    const canvas = queue.shift()
    if (!canvas) {
      worker?.terminate()
      return
    }
    const id = canvas.dataset.pattern as NewFamilyId
    const paint = (image: ImageData) => {
      canvas.width = image.width
      canvas.height = image.height
      canvas.getContext('2d')?.putImageData(image, 0, 0)
      canvas.hidden = false
      next()
    }
    const cached = pictures.get(id)
    if (cached) return paint(cached)

    function request() {
      worker ??= new Worker(new URL('./relief.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }: MessageEvent<ImageData>) => {
        pictures.set(id, data)
        paint(data)
      }
      worker.postMessage(id)
    }
    if (typeof window.requestIdleCallback === 'function') {
      const idle = window.requestIdleCallback(request, { timeout: 800 })
      cancel = () => window.cancelIdleCallback(idle)
    } else {
      const timer = window.setTimeout(request, 50)
      cancel = () => window.clearTimeout(timer)
    }
  }

  next()
  return () => { cancel?.(); worker?.terminate() }
}

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
  const index = buttons.indexOf(event.target as HTMLButtonElement)
  const across = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1
  const columns = groups[0].ids.length
  const row = index - index % columns
  const targets: Record<string, number> = {
    ArrowLeft: index - across, ArrowRight: index + across,
    ArrowUp: index - columns, ArrowDown: index + columns,
    Home: row, End: row + columns - 1,
  }
  if (index < 0 || !Object.hasOwn(targets, event.key)) return
  event.preventDefault()
  buttons[targets[event.key]]?.focus()
}

export function FamilyPicker({ value, onChange }: { value: FamilyId; onChange: (id: FamilyId) => void }) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (root.current) return fillPictures(root.current)
  }, [])
  useEffect(() => {
    const active = root.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
    const row = active?.parentElement
    if (!active || !row) return
    const box = active.getBoundingClientRect()
    const bounds = row.getBoundingClientRect()
    if (box.left < bounds.left) row.scrollLeft += box.left - bounds.left
    if (box.right > bounds.right) row.scrollLeft += box.right - bounds.right
  }, [value])

  return (
    <div className="td-picker" role="group" aria-label={COPY.shape.family} ref={root} onKeyDown={moveFocus}>
      {groups.map(({ label, ids }) => {
        const selected = ids.find(id => id === value)
        return (
          <div className="td-picker-group" role="group" aria-label={label} key={label}>
            <div className="td-picker-heading" aria-hidden="true">
              <span>{label}</span>
              {selected && <strong>{getFamily(selected).name}</strong>}
            </div>
            <div className="td-picker-row">
              {ids.map(id => (
                <button key={id} type="button" className="td-family" aria-pressed={id === value}
                  tabIndex={id === (selected ?? ids[0]) ? 0 : -1}
                  onClick={() => onChange(id)}>
                  {isNewFamily(id) && <canvas data-pattern={id} aria-hidden="true" hidden />}
                  <FamilyGlyph id={id} />
                  <span>{getFamily(id).name}</span>
                </button>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
