import { useEffect, useLayoutEffect, useMemo, useRef, type PointerEvent } from 'react'
import { DRAW_COPY as words } from '@/lib/tile-designer/copyRound2'
import { simplify } from '@/lib/tile-designer/drawing/simplify'
import { tileBounds } from '@/lib/tile-designer/outline'
import type { Drawing, DrawStroke, Heightfield, SizeSpec } from '@/lib/tile-designer/types'
import { faceStyle, paint, previewPicture, shade } from './drawPicture'

type Brush = Omit<DrawStroke, 'pts'>

function thin(points: DrawStroke['pts']): DrawStroke['pts'] {
  let pts = simplify(points)
  for (let tolerance = 2; pts.length > 400; tolerance *= 2) pts = simplify(points, tolerance)
  return pts
}
type Props = {
  size: SizeSpec
  drawing: Drawing
  field?: Heightfield
  brush: Brush
  change: (drawing: Drawing) => boolean
}

export function DrawingPicture({ size, drawing, field }: Pick<Props, 'size' | 'drawing' | 'field'>) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (ref.current) paint(ref.current, field ? shade(field) : previewPicture(drawing, size))
  }, [drawing, size, field])
  return <canvas ref={ref} style={faceStyle(size)} aria-hidden="true" />
}

function startPreview(canvas: HTMLCanvasElement, size: SizeSpec) {
  let worker: Worker | undefined
  let revision = 0, busy = false
  let frame = 0
  let pending: (() => Drawing) | null = null
  function schedule() {
    if (!busy && !frame && pending) frame = requestAnimationFrame(render)
  }
  function send(value: (() => Drawing) | null) {
    pending = value
    if (!value) revision++
    schedule()
  }
  function render() {
    frame = 0
    if (!pending) return
    const value = pending()
    pending = null
    if (worker) {
      busy = true
      worker.postMessage({ revision, drawing: value, size })
    } else paint(canvas, previewPicture(value, size))
  }
  try {
    worker = new Worker(new URL('./draw.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<{ revision: number; image: ImageData }>) => {
      if (revision === data.revision) paint(canvas, data.image)
      busy = false
      schedule()
    }
    worker.onerror = () => {
      worker?.terminate()
      worker = undefined
      busy = false
      schedule()
    }
  } catch { /* The same grid can be shaded here. */ }
  return { send, stop: () => { cancelAnimationFrame(frame); worker?.terminate() } }
}

export function DrawCanvas({ size, drawing, brush, change, field }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const ring = useRef<SVGCircleElement>(null)
  const line = useRef<SVGPolylineElement>(null)
  const active = useRef<{ id: number; points: DrawStroke['pts']; brush: Brush } | null>(null)
  const preview = useRef<ReturnType<typeof startPreview> | null>(null)
  const { widthMm: w, heightMm: h } = tileBounds(size)
  const face = useMemo(() => faceStyle(size), [size])

  useEffect(() => {
    const job = startPreview(canvas.current!, size)
    preview.current = job
    return job.stop
  }, [size])

  useLayoutEffect(() => {
    if (!canvas.current || active.current) return
    preview.current?.send(null)
    paint(canvas.current, field ? shade(field) : previewPicture(drawing, size))
  }, [drawing, field, size])

  function stroke(points: DrawStroke['pts'], tool: Brush): Drawing {
    return { ...drawing, strokes: [...drawing.strokes, { ...tool, pts: thin(points) }] }
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    const current = active.current
    if (current && current.id !== event.pointerId) return
    const box = event.currentTarget.getBoundingClientRect()
    const x = Math.max(0, Math.min(w, (event.clientX - box.left) * w / box.width))
    const y = Math.max(0, Math.min(h, (event.clientY - box.top) * h / box.height))
    ring.current?.removeAttribute('visibility')
    ring.current?.setAttribute('cx', String(x))
    ring.current?.setAttribute('cy', String(y))
    if (!current) return
    const { points } = current
    const last = points.at(-1)
    if (last && Math.hypot(x - w / 2 - last[0], h / 2 - y - last[1]) < 1) return
    points.push([x - w / 2, h / 2 - y])
    // A very long scribble is thinned on the way, so it stays quick.
    if (points.length >= 1500) points.splice(0, points.length, ...thin(points))
    const point = line.current?.ownerSVGElement?.createSVGPoint()
    if (point) {
      point.x = x
      point.y = y
      line.current?.points.appendItem(point)
      if (line.current && line.current.points.numberOfItems > 1500) line.current.points.removeItem(0)
    }
    preview.current?.send(() => stroke(points, current.brush))
  }

  function finish(event: PointerEvent<HTMLCanvasElement>, save: boolean) {
    const current = active.current
    if (!current || current.id !== event.pointerId) return
    if (save) move(event)
    active.current = null
    if (event.pointerType !== 'mouse') ring.current?.setAttribute('visibility', 'hidden')
    line.current?.points.clear()
    preview.current?.send(null)
    if (!save || !change(stroke(current.points, current.brush))) {
      paint(event.currentTarget, field ? shade(field) : previewPicture(drawing, size))
    }
  }

  return (
    <div className="td-draw-area">
      <div className="td-draw-face" style={{ width: 'min(100cqw, ' + (100 * w / h) + 'cqh)', aspectRatio: face.aspectRatio }}>
        <canvas data-draw-canvas="" ref={canvas} aria-label={words.canvas} style={face}
          onPointerDown={event => {
            if (active.current || event.button !== 0) return
            event.currentTarget.setPointerCapture(event.pointerId)
            active.current = { id: event.pointerId, points: [], brush }
            move(event)
          }}
          onPointerLeave={() => { if (!active.current) ring.current?.setAttribute('visibility', 'hidden') }}
          onPointerMove={move} onPointerUp={event => finish(event, true)}
          onPointerCancel={event => finish(event, false)} onLostPointerCapture={event => finish(event, false)} />
        {!drawing.strokes.length && <span aria-hidden="true">{words.hint}</span>}
        <svg viewBox={'0 0 ' + w + ' ' + h} aria-hidden="true">
          <polyline ref={line} fill="none" stroke="#fff9e7" strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          <circle ref={ring} cx={w / 2} cy={h / 2} r={brush.widthMm / 2} fill="none" stroke="#49382a" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
    </div>
  )
}
