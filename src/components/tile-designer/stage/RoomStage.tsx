import { useEffect, useEffectEvent, useState, type ComponentPropsWithoutRef, type Ref } from 'react'
import type PlateView from '../plate/PlateView'
import type { PlateViewHandle } from '../plate/PlateView'

type Frame = ComponentPropsWithoutRef<typeof PlateView> & { url: string }
type Status = 'loading' | 'ready' | 'failed'
type Props = {
  renderer: typeof PlateView
  frame: Frame | null
  plateRef: Ref<PlateViewHandle>
  onStatus: (url: string, status: Status) => void
}

// Retain the last drawn plate underneath until the replacement has actually
// drawn. A new request can replace an unfinished load without a blank frame.
export default function RoomStage({ renderer, frame, plateRef, onStatus }: Props) {
  const [shown, setShown] = useState<Frame | null>(null)
  const [outgoing, setOutgoing] = useState<Frame | null>(null)
  useEffect(() => {
    if (!outgoing) return
    const id = window.setTimeout(() => setOutgoing(null), 460)
    return () => window.clearTimeout(id)
  }, [outgoing])
  const layers = [outgoing, shown].filter((f): f is Frame => !!f && f.url !== frame?.url)
  if (frame) layers.push(frame)
  return layers.map(layer => {
    const current = layer.url === frame?.url
    return (
      <Layer key={layer.url} renderer={renderer} frame={layer} active={current} plateRef={plateRef}
        onStatus={(url, status) => {
          if (status === 'ready' && shown?.url !== url) {
            setOutgoing(matchMedia('(prefers-reduced-motion: reduce)').matches ? null : shown)
            setShown(layer)
          }
          onStatus(url, status)
        }} />
    )
  })
}

function Layer({ renderer: Renderer, frame, active, plateRef, onStatus }: Props & { frame: Frame; active: boolean }) {
  const [status, setStatus] = useState<Status>('loading')
  const { url, ...props } = frame
  const report = useEffectEvent(onStatus)
  useEffect(() => { if (active) report(url, status) }, [active, status, url])
  return (
    <div className="td-canvas td-plate-layer" data-visible={status === 'ready'}>
      <Renderer {...props} geometry={active ? props.geometry : null} ref={active ? plateRef : undefined} onStatus={setStatus} />
    </div>
  )
}
