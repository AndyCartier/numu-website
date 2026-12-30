import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { COPY } from '@/lib/tile-designer/copy'
import { getFamily } from '@/lib/tile-designer/families'
import type { FamilyId } from '@/lib/tile-designer/types'

const groups: { label: string; ids: FamilyId[] }[] = [
  { label: 'Calm', ids: ['pillow', 'terrace', 'drops', 'whirl', 'petals', 'craters'] },
  { label: 'Lines', ids: ['fluted', 'arc', 'quarter', 'dunes', 'grain', 'river', 'labyrinth'] },
  { label: 'Cells', ids: ['cell', 'voronoi', 'coffer', 'dots', 'pebbles'] },
  { label: 'Woven', ids: ['weave', 'bricks', 'herringbone', 'rings', 'blocks'] },
]

function groupFor(value: FamilyId) {
  // Saved Tilted crosses designs open Woven without adding a choice.
  return groups.find(group => group.ids.includes(value)) ?? groups[3]
}

const pictures = new Map<FamilyId, ImageData>()

function fillPictures(root: HTMLElement) {
  const queue = Array.from(root.querySelectorAll('canvas'))
  let worker: Worker | undefined
  let cancel: (() => void) | undefined

  function stop() {
    cancel?.()
    worker?.terminate()
  }

  function next() {
    const canvas = queue.shift()
    if (!canvas) {
      worker?.terminate()
      return
    }
    const id = canvas.dataset.pattern as FamilyId
    const paint = (image: ImageData) => {
      canvas.width = image.width
      canvas.height = image.height
      canvas.getContext('2d')?.putImageData(image, 0, 0)
      next()
    }
    const cached = pictures.get(id)
    if (cached) return paint(cached)

    function request() {
      try {
        worker ??= new Worker(new URL('./relief.worker.ts', import.meta.url), { type: 'module' })
        worker.onerror = event => {
          event.preventDefault()
          stop()
        }
        worker.onmessageerror = stop
        worker.onmessage = ({ data }: MessageEvent<ImageData>) => {
          pictures.set(id, data)
          paint(data)
        }
        worker.postMessage(id)
      } catch {
        // Leave the plain tiles in place when workers are unavailable.
        stop()
      }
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
  return stop
}

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
  const index = buttons.indexOf(event.target as HTMLButtonElement)
  if (index < 0) return
  const across = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1
  const count = buttons.length
  const column = index % 3
  const targets: Record<string, number> = {
    ArrowLeft: (index - across + count) % count,
    ArrowRight: (index + across + count) % count,
    Home: 0, End: count - 1,
  }
  if (event.currentTarget.getAttribute('role') === 'radiogroup') {
    targets.ArrowUp = index >= 3 ? index - 3 : column + 3 * Math.floor((count - 1 - column) / 3)
    targets.ArrowDown = index + 3 < count ? index + 3 : column
  }
  if (!Object.hasOwn(targets, event.key)) return
  event.preventDefault()
  const target = buttons[targets[event.key]]
  if (target === event.target) return
  target.focus()
  target.click()
}

export function FamilyPicker({ value, onChange }: { value: FamilyId; onChange: (id: FamilyId) => void }) {
  const prefix = useId()
  const root = useRef<HTMLDivElement>(null)
  const [view, setView] = useState(() => ({ value, group: groupFor(value) }))
  if (view.value !== value) setView({ value, group: value === 'drawn' || value === 'custom' ? view.group : groupFor(value) })
  const tabStop = view.group.ids.includes(value) ? value : view.group.ids[0]

  useEffect(() => {
    if (root.current) return fillPictures(root.current)
  }, [view.group])

  return (
    <div className="td-picker" ref={root}>
      {value === 'crosses' && <strong>{getFamily(value).name}</strong>}
      <div className="td-picker-tabs" role="tablist" aria-label={COPY.shape.family} onKeyDown={moveFocus}>
        {groups.map(group => (
          <button key={group.label} type="button" role="tab" id={prefix + group.label}
            className={group === view.group ? 'td-chip is-on' : 'td-chip'}
            aria-controls={prefix + '-panel-' + group.label} aria-selected={group === view.group}
            tabIndex={group === view.group ? 0 : -1} onClick={() => setView({ value, group })}>
            {group.label}
          </button>
        ))}
      </div>
      {groups.map(group => (
        <div key={group.label} role="tabpanel" id={prefix + '-panel-' + group.label}
          aria-labelledby={prefix + group.label} hidden={group !== view.group}>
          {group === view.group && (
            <div className="td-picker-grid" role="radiogroup" aria-labelledby={prefix + group.label} onKeyDown={moveFocus}>
              {group.ids.map(id => (
                <button key={id} type="button" className="td-family" role="radio" aria-checked={id === value}
                  tabIndex={id === tabStop ? 0 : -1}
                  onClick={() => onChange(id)}>
                  <canvas data-pattern={id} width={1} height={1} aria-hidden="true" />
                  <span>{getFamily(id).name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
