'use client'

import type { MouseEvent } from 'react'
import { PACK_COPY } from '@/lib/tile-designer/copyRound2'
import { sheetLink } from '@/lib/tile-designer/leadPack'
import type { LinkView } from '@/lib/tile-designer/linkView'
import type { TileDesign } from '@/lib/tile-designer/types'

type Props = {
  design: TileDesign
  room?: string | null
  light: string
  wallMm: [number, number]
  /** The wall entered on the Size step and whether the joints follow it, for the way back to the design. */
  view?: LinkView
  snapshot?: () => Promise<string | null> | undefined
}

export default function PackLink({ design, room, light, wallMm, view, snapshot }: Props) {
  const href = sheetLink(design, '', { room, light, wallMm: view?.wallMm, fit: view?.fit })

  // Only the tab opened by this click can request the composited still. Nothing goes into storage or the URL.
  function open(event: MouseEvent<HTMLAnchorElement>) {
    if (!snapshot) return
    const tab = window.open(href, '_blank')
    if (!tab) return
    event.preventDefault()
    const picture = snapshot()?.catch(() => null)
    const stop = () => window.removeEventListener('message', respond)
    const timer = window.setTimeout(stop, 60000)
    function respond(e: MessageEvent) {
      if (e.origin !== location.origin || e.source !== tab || e.data !== href) return
      stop()
      window.clearTimeout(timer)
      Promise.resolve(picture).then(url => tab?.postMessage({ url, wallMm }, location.origin))
    }
    window.addEventListener('message', respond)
  }

  return <a className="td-ghost" href={href} target="_blank" rel="noopener" onClick={open}>{PACK_COPY.open}</a>
}
