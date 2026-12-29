'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { useMotionAllowed } from './useMotionAllowed'

/**
 * The tool on the home page: one tile multiplies into a wall, three patterns and finishes in turn. Filmed from the
 * tool itself. The film loads only when the section is near, plays only while in view, and can be paused.
 */
export default function TileHomeSection() {
  const root = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const motion = useMotionAllowed()
  const [near, setNear] = useState(false)
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    const el = root.current
    if (!el || !motion || typeof IntersectionObserver === 'undefined') return
    const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); seen.disconnect() } }, { rootMargin: '500px 0px' })
    seen.observe(el)
    return () => seen.disconnect()
  }, [motion])

  useEffect(() => {
    const el = video.current
    if (!el) return
    if (paused) { el.pause(); return }
    const inView = new IntersectionObserver(([e]) => { if (e.isIntersecting) el.play().catch(() => {}); else el.pause() }, { threshold: .15 })
    inView.observe(el)
    return () => inView.disconnect()
  }, [near, motion, paused])

  return (
    <div ref={root} id="your-tile" className="tile-home" role="region" aria-labelledby="your-tile-title">
      <div className="tile-home-media">
        <picture>
          <source media="(max-width: 900px)" srcSet="/tile-designer/invite/wall-poster-phone.webp" />
          { }
          <img src="/tile-designer/invite/wall-poster.webp" alt="A living room with a wall of orange relief tiles behind a pale sofa" width={1440} height={810} loading="lazy" decoding="async" />
        </picture>
        {motion && near && (
          <>
            <video ref={video} muted loop playsInline preload="auto" aria-hidden="true" tabIndex={-1} disablePictureInPicture>
              <source media="(max-width: 900px)" src="/tile-designer/invite/wall-loop-phone.mp4" type="video/mp4" />
              <source src="/tile-designer/invite/wall-loop.mp4" type="video/mp4" />
            </video>
            <button type="button" className="tile-home-pause" onClick={() => setPaused(p => !p)} aria-label={paused ? 'Play the film' : 'Pause the film'}>
              <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">{paused ? <path d="M3 1l10 6-10 6z" /> : <path d="M2 1h3.5v12H2zM8.5 1H12v12H8.5z" />}</svg>
            </button>
          </>
        )}
      </div>
      <div className="tile-home-copy">
        <h2 id="your-tile-title" className="font-display">Design<br />your tile.</h2>
        <p>Choose a pattern, see it on your own wall, send it to us.</p>
        <Link href="/design-your-tile" className="tile-cta" data-tile-entry="homepage">Design your tile <span aria-hidden="true">→</span></Link>
        <p className="tile-home-note">Film: visualisations made with the tool.</p>
      </div>
    </div>
  )
}
