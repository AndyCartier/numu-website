import { useDeferredValue, useEffect, useRef, useState, type FormEvent } from 'react'
import { isNewFamily } from '@/lib/tile-designer/patterns/ids'
import type { Heightfield, TileDesign } from '@/lib/tile-designer/types'

type Drag = { base: TileDesign; preview?: Heightfield }

// Keep the last full mesh for exports. Only the stage uses the coarse field.
export function usePatternDrag(design: TileDesign) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const timer = useRef(0)
  const active = drag !== null
  const { shape, size } = design
  const request = useRef<((value: TileDesign) => void) | null>(null)

  function onInputCapture(event: FormEvent<HTMLElement>) {
    if (!(event.target instanceof HTMLInputElement) || event.target.type !== 'range' || event.target.closest('.td-draw')) return
    if (!isNewFamily(shape.primary) && !(shape.secondary && isNewFamily(shape.secondary))) return
    setDrag(current => current ?? { base: design })
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setDrag(null), 180)
  }

  useEffect(() => {
    if (!active) return
    const worker = new Worker(new URL('./relief.worker.ts', import.meta.url), { type: 'module' })
    let busy = false
    let pending: TileDesign | null = null
    // Keep only the newest input while a field is being built.
    function send(value: TileDesign) {
      if (busy) {
        pending = value
        return
      }
      busy = true
      worker.postMessage({ shape: value.shape, size: value.size })
    }
    request.current = send
    worker.onmessage = ({ data }: MessageEvent<Heightfield>) => {
      setDrag(current => current && { base: current.base, preview: data })
      busy = false
      if (pending) {
        send(pending)
        pending = null
      }
    }
    return () => {
      window.clearTimeout(timer.current)
      worker.terminate()
      request.current = null
    }
  }, [active])

  useEffect(() => {
    if (active) request.current?.(design)
  }, [active, design])

  const deferred = useDeferredValue(drag ?? design)
  return {
    onInputCapture,
    settled: 'base' in deferred ? deferred.base : deferred,
    preview: 'base' in deferred ? deferred.preview : undefined,
  }
}
