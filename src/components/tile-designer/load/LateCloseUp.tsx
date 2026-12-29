'use client'

/**
 * The close-up (TileCloseUp.tsx) with its 3D renderer fetched after the controls, not before them. Until its first frame
 * a still picture of the default tile stands in (StillTile.tsx). The handle is there from the start: the pose and
 * the opening set early are kept and given to the live view when it mounts.
 */
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ComponentProps, type Ref } from 'react'
import type TileCloseUp from '../TileCloseUp'
import type { IntroState, SnapshotHandle, StagePose } from '../TileCloseUp'
import type { LightSpec } from '@/lib/tile-designer/types'
import StillTile from './StillTile'
import { pageSettled } from './firstPictures'

type Module = typeof import('../TileCloseUp')
let loaded: Module | null = null
let pending: Promise<Module> | null = null
function load() {
  pending ??= import('../TileCloseUp').then(m => (loaded = m), e => { pending = null; throw e })
  return pending
}
if (typeof window !== 'undefined') {
  load().catch(() => { /* asked for again on mount */ })
  // The live tile's three textures go ahead of the pictures further down the page. Same request as three's loader makes.
  for (const src of ['palmyco-colour.jpg', 'palmyco-height.jpg', 'look/fleck.jpg']) {
    const im = new Image()
    im.crossOrigin = 'anonymous'
    im.fetchPriority = 'high'
    im.src = `/tile-designer/${src}`
  }
}

type FlatInput = Parameters<Module['renderWallFlat']>[0]
/** renderWallFlat under the close-up light, loading the renderer if it is not here yet. */
export async function renderWallFlat({ light, ...input }: Omit<FlatInput, 'light'> & { light?: Partial<LightSpec> }) {
  const [m, { CLOSE_UP_LIGHT }] = await Promise.all([load(), import('../tileField')])
  return m.renderWallFlat({ ...input, light: { ...CLOSE_UP_LIGHT, ...light } })
}

type Props = Omit<ComponentProps<typeof TileCloseUp>, 'ref'> & {
  ref: Ref<SnapshotHandle>
  /** The still may show: the visitor started on the default design. */
  still: boolean
  /** The design is no longer the one in the still. */
  changed: boolean
  /** The live tile takes over from a still that is on screen: the opening would hide a tile already seen. */
  onStillSeen(): void
}

export default function LateCloseUp({ ref, still, changed, onStillSeen, onFirstFrame, onNoRenderer, ...props }: Props) {
  const [mod, setMod] = useState(loaded)
  const [error, setError] = useState<unknown>(null)
  const [picture, setPicture] = useState<'on' | 'leaving' | 'gone'>(still ? 'on' : 'gone')
  const box = useRef<HTMLDivElement>(null)
  const live = useRef<SnapshotHandle | null>(null)
  const early = useRef<{ pose: StagePose | null; intro: IntroState | null }>({ pose: null, intro: null })
  useImperativeHandle(ref, () => ({
    snapshot: () => live.current?.snapshot() ?? Promise.resolve(null),
    resetTilt: () => live.current?.resetTilt(),
    setPose(pose) { early.current.pose = pose; live.current?.setPose(pose) },
    setIntro(intro) { early.current.intro = intro; live.current?.setIntro(intro) },
  }), [])
  const attach = useCallback((handle: SnapshotHandle | null) => {
    live.current = handle
    handle?.setPose(early.current.pose)
    handle?.setIntro(early.current.intro)
  }, [])
  useEffect(() => {
    if (mod) return
    let here = true
    load().then(m => { if (here) setMod(m) }, e => { if (here) setError(() => e) })
    return () => { here = false }
  }, [mod])
  useEffect(() => {
    if (picture !== 'leaving') return
    const timer = window.setTimeout(() => setPicture('gone'), 360)
    return () => window.clearTimeout(timer)
  }, [picture])
  const first = () => {
    const seen = box.current && Number(getComputedStyle(box.current).opacity) > 0
    if (seen) {
      onStillSeen()
      // Two frames on, the live tile has drawn its resting light under the still.
      requestAnimationFrame(() => requestAnimationFrame(() => setPicture('leaving')))
    } else setPicture('gone')
    pageSettled()
    onFirstFrame?.()
  }
  if (error) throw error
  const Live = mod?.default
  return (
    <>
      {Live && <Live ref={attach} {...props} onFirstFrame={first} onNoRenderer={() => { pageSettled(); onNoRenderer?.() }} />}
      {picture !== 'gone' && <StillTile ref={box} resume state={picture === 'leaving' ? 'leaving' : changed ? 'stale' : undefined} />}
    </>
  )
}
