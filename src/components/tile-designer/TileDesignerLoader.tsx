'use client'

import { Component, Suspense, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import type { COPY } from '@/lib/tile-designer/copy'
import Link from 'next/link'
import StillTile from './load/StillTile'

/** The words of the shell come from the page: copy.ts brings the tile's geometry code with it, which the shell can do without. */
export type ShellWords = Pick<typeof COPY, 'eyebrow' | 'loading' | 'views' | 'steps' | 'unavailable'>

/**
 * The shell at its final sizes (stage well, view tabs, wall label, panel, step row, the first step's controls and the
 * Next button), so the designer mounts without a shift. Every value is a flat bar at its real size, breathing slowly
 * (td-motion.css); the words of the frame (tabs, steps) are there at once.
 */
export function ShellFallback({ words }: { words: ShellWords }) {
  return (
    <section className="td-shell" aria-busy="true" aria-label={words.eyebrow}>
      <div className="td-stage">
        <div className="td-viewport">
          <p className="td-loading" role="status">{words.loading}</p>
          <StillTile />
          <div className="td-label td-label-skel" aria-hidden="true">
            <span className="td-skel-bar" /><span className="td-skel-bar" /><span className="td-skel-bar" />
          </div>
        </div>
        <div className="td-viewbar td-viewbar-ghost" aria-hidden="true">
          {[words.views.tile, words.views.room, words.views.photo].map(v => <span key={v} className="td-viewbtn">{v}</span>)}
        </div>
      </div>
      <div className="td-panel">
        <div className="td-steps" aria-hidden="true">
          {(Object.keys(words.steps) as (keyof ShellWords['steps'])[]).map(s => (
            <span key={s} className="td-step"><span className="td-step-word">{words.steps[s]}</span><span className="td-step-val">{'\u00a0'}</span></span>
          ))}
        </div>
        <div className="td-panel-body td-skel" aria-hidden="true">
          <span className="td-skel-bar td-skel-sub" />
          <div className="td-families">{Array.from({ length: 6 }, (_, i) => <span key={i} className="td-skel-bar td-skel-family" />)}</div>
          <div className="td-chips">{[64, 84, 90].map(w => <span key={w} className="td-skel-bar td-skel-chip" style={{ inlineSize: w }} />)}</div>
        </div>
        <div className="td-panel-foot" aria-hidden="true"><span /><span className="td-skel-bar td-skel-primary" /></div>
      </div>
    </section>
  )
}

// The intro can fetch the same chunk without mounting the designer.
export function preloadDesigner() {
  void import('./load/Designer').catch(() => {})
}

const Designer = dynamic(() => import('./load/Designer'))

/** If the designer's code fails to load or throws, the visitor still gets a way to reach NUMU. */
export function DesignerUnavailable({ words }: { words: ShellWords }) {
  return (
    <section className="td-shell td-unavailable" aria-label={words.eyebrow}>
      <p>{words.unavailable.text}</p>
      <Link className="td-primary" href="/#contact">{words.unavailable.link}</Link>
    </section>
  )
}

class DesignerBoundary extends Component<{ words: ShellWords; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? <DesignerUnavailable words={this.props.words} /> : this.props.children }
}

export default function TileDesignerLoader({ words }: { words: ShellWords }) {
  const shell = <ShellFallback words={words} />
  return <DesignerBoundary words={words}><Suspense fallback={shell}><Designer shell={shell} /></Suspense></DesignerBoundary>
}
