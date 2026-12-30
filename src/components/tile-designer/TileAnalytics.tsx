'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import * as analytics from '@/lib/analytics'
import { createTileTracker } from '@/lib/tile-designer/events'
import type { ChapterId } from './stage/chapters'

const Tracker = createContext<ReturnType<typeof createTileTracker>>(() => {})
export const useTileTracker = () => useContext(Tracker)

export function TileAnalytics({ chapter, children }: { chapter: ChapterId; children: ReactNode }) {
  const [track] = useState(() => createTileTracker(analytics))
  useEffect(() => {
    if (!analytics.isMeasuredHost(window.location.hostname)) return
    let timer: number | undefined
    function restart() {
      window.clearTimeout(timer)
      if (!document.hidden && analytics.readAnalyticsState() === 'on') {
        timer = window.setTimeout(() => {
          if (!document.hidden) track('tile_step', chapter)
        }, 1000)
      }
    }
    restart()
    const unsubscribe = analytics.subscribeAnalyticsState(restart)
    document.addEventListener('visibilitychange', restart)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', restart)
      unsubscribe()
    }
  }, [chapter, track])
  return <Tracker.Provider value={track}>{children}</Tracker.Provider>
}
