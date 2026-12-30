'use client'

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { isMeasuredHost, readAnalyticsState } from '@/lib/analytics'
import type { COPY } from '@/lib/tile-designer/copy'
import { createTileTracker } from '@/lib/tile-designer/events'
import TileDesignerLoader, { ShellFallback, type ShellWords } from '../TileDesignerLoader'
import { opensDesigner, STARTED_KEY } from './entry'
import Film from './Film'
import './intro.css'

type Props = { title: string; teaser: typeof COPY.teaser; words: ShellWords; savedKey: string }

const never = () => () => {}

function stored(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}

export default function TileIntro({ title, teaser, words, savedKey }: Props) {
  // Client navigation can skip the inline script that handles the first paint.
  const ready = useSyncExternalStore(never, () => true, () => false)
  const [screen, setScreen] = useState(() => {
    if (typeof window === 'undefined') return 'film'
    return opensDesigner({}, stored(savedKey), stored(STARTED_KEY)) ? 'tool' : 'film'
  })
  const [track] = useState(() => createTileTracker({ isMeasuredHost, readAnalyticsState }))
  const startButton = useRef<HTMLButtonElement>(null)
  const returning = useRef(false)

  useLayoutEffect(() => {
    function restore(event: PopStateEvent) {
      if (typeof event.state?.tileIntro !== 'boolean') return
      returning.current = event.state.tileIntro
      setScreen(returning.current ? 'film' : 'tool')
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [])

  useLayoutEffect(() => {
    if (!ready || screen !== 'film') return
    track('tile_intro', 'shown')
    if (returning.current) startButton.current?.focus({ preventScroll: true })
  }, [ready, screen, track])

  function start() {
    history.replaceState({ ...history.state, tileIntro: true }, '')
    history.pushState({ ...history.state, tileIntro: false }, '')
    try { localStorage.setItem(STARTED_KEY, '1') } catch { /* Storage is optional. */ }
    track('tile_intro', 'started')
    startButton.current?.closest('main')?.focus({ preventScroll: true })
    setScreen('tool')
  }

  if (ready && screen === 'tool') return <TileDesignerLoader words={words} />
  return (
    <>
      {!ready && <ShellFallback words={words} />}
      <section className="td-teaser" data-ready={ready || undefined}>
        <div className="td-teaser-copy">
          <h1 className="td-title">{title}</h1>
          <p>{teaser.line}</p>
          <button ref={startButton} type="button" className="td-primary" onClick={start}>{teaser.start}</button>
        </div>
        {ready && <Film words={teaser} />}
      </section>
    </>
  )
}
