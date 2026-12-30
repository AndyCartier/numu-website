import { useLayoutEffect, useRef, useState } from 'react'
import type { COPY } from '@/lib/tile-designer/copy'
import { preloadDesigner } from '../TileDesignerLoader'

const path = '/tile-designer/teaser/'

function scheduleDesigner() {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(preloadDesigner)
    return () => window.cancelIdleCallback(id)
  }
  const id = window.setTimeout(preloadDesigner, 500)
  return () => window.clearTimeout(id)
}

export default function Film({ words }: { words: typeof COPY.teaser }) {
  const film = useRef<HTMLVideoElement>(null)
  const [mode, setMode] = useState<'still' | 'playing' | 'paused'>('playing')
  const toggle = useRef<() => void>(() => {})

  useLayoutEffect(() => {
    const video = film.current!
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } }
    const source = path + (matchMedia('(max-width: 899px)').matches ? 'film-720.mp4' : 'film-1080.mp4')
    let wanted = !motion.matches && !connection?.saveData
    let visible = false
    let attempt = 0
    let cancelIdle: (() => void) | undefined

    function still() {
      wanted = false
      video.poster = path + 'still.webp'
      if (video.hasAttribute('src')) {
        video.removeAttribute('src')
        video.load()
      }
      setMode('still')
    }

    function update() {
      const current = ++attempt
      if (!wanted || !visible || document.hidden) {
        video.pause()
        return
      }
      if (!video.hasAttribute('src')) {
        video.poster = path + 'first.webp'
        video.muted = true
        video.src = source
      }
      setMode('playing')
      video.play().catch(() => {
        if (current === attempt) still()
      })
    }

    toggle.current = () => {
      wanted = !wanted
      if (!wanted) setMode('paused')
      update()
    }
    function ready() { cancelIdle ??= scheduleDesigner() }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      update()
    })
    if (!wanted) still()
    observer.observe(video)
    video.addEventListener('canplay', ready)
    document.addEventListener('visibilitychange', update)
    return () => {
      wanted = false
      attempt++
      video.pause()
      observer.disconnect()
      video.removeEventListener('canplay', ready)
      document.removeEventListener('visibilitychange', update)
      cancelIdle?.()
    }
  }, [])

  const playing = mode === 'playing'
  const label = playing ? words.pause : words.play
  return (
    <>
      <video ref={film} aria-hidden="true" muted loop playsInline preload="none" width="1080" height="1350" />
      <span className="td-teaser-description">{words.description}</span>
      <button type="button" className="td-teaser-toggle" onClick={() => toggle.current()} aria-label={label}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <path d={playing ? 'M3 2h3v12H3zm7 0h3v12h-3z' : 'M3 1l11 7-11 7z'} />
        </svg>
        {mode === 'still' && label}
      </button>
    </>
  )
}
