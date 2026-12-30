import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import { allowGrowthFilm } from '@/lib/tile-designer/grownLoop'

const poster = '/tile-designer/grown/still.webp'
const alt = 'Time lapse of plant fibre turning into a white mycelium block'

export default function GrownLoop({ ready, hex }: { ready: boolean; hex: boolean }) {
  const film = useRef<HTMLVideoElement>(null)
  const [enabled, setEnabled] = useState(false)
  const [paused, setPaused] = useState(false)
  const className = hex ? 'td-grown td-grown-hex' : 'td-grown'

  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const { connection } = navigator as Navigator & { connection?: EventTarget & { saveData?: boolean } }
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 500))
    let id: number | undefined
    function cancel() {
      if (id !== undefined) (window.cancelIdleCallback ?? window.clearTimeout)(id)
    }
    function update() {
      cancel()
      if (allowGrowthFilm(ready, motion.matches, !!connection?.saveData)) id = idle(() => setEnabled(true))
      else setEnabled(false)
    }
    update()
    motion.addEventListener('change', update)
    connection?.addEventListener?.('change', update)
    return () => {
      cancel()
      motion.removeEventListener('change', update)
      connection?.removeEventListener?.('change', update)
    }
  }, [ready])

  useEffect(() => {
    const video = film.current
    if (!video || paused) return
    let visible = false
    const sync = () => {
      if (!visible || document.hidden) video.pause()
      else video.play().catch(() => {
        if (visible && !document.hidden) setPaused(true)
      })
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      sync()
    })
    observer.observe(video)
    document.addEventListener('visibilitychange', sync)
    return () => {
      visible = false
      video.pause()
      observer.disconnect()
      document.removeEventListener('visibilitychange', sync)
    }
  }, [enabled, paused])

  if (!enabled) return (
    <span className={className}>
      <Image unoptimized src={poster} width={72} height={72} alt={alt} />
    </span>
  )
  return (
    <button type="button" className={className} aria-description={alt} aria-label={paused ? 'Play the growth film' : 'Pause the growth film'}
      onClick={() => setPaused(!paused)}>
      <video ref={film} muted playsInline loop poster={poster} src="/tile-designer/grown/loop.mp4" aria-label={alt} />
    </button>
  )
}
