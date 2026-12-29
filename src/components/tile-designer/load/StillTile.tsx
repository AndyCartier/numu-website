'use client'

import { useState, type Ref } from 'react'
import './still.css'

const WAIT_MS = 600

/**
 * The default tile at rest as a picture, in the first HTML and until the live tile has drawn. The files are captures
 * of the live close-up: take them again when the default design, the first frame (framing.ts) or its light changes.
 * resume: continue the wait or fade of the picture this one replaces, so the change of tree is not seen.
 */
export default function StillTile({ ref, state, resume }: { ref?: Ref<HTMLDivElement>; state?: 'stale' | 'leaving'; resume?: boolean }) {
  const [delay] = useState(() => {
    const before = resume ? document.querySelector('.td-still')?.getAnimations?.()[0]?.currentTime : null
    return typeof before === 'number' ? `${Math.round(WAIT_MS - before)}ms` : undefined
  })
  return (
    <div ref={ref} className="td-still" data-state={state} style={delay ? { animationDelay: delay } : undefined}>
      <picture>
        <source media="(min-width: 900px), (min-width: 660px) and (max-height: 540px)" srcSet="/tile-designer/still/laptop.webp" width={2400} height={963} />
        <img src="/tile-designer/still/phone.webp" alt="" width={1572} height={592} decoding="sync" fetchPriority="high" />
      </picture>
    </div>
  )
}
