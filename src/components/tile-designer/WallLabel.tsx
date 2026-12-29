'use client'

/**
 * The wall label: the one label on every render (close up, rooms, plain wall, the visitor's wall, no 3D).
 * Three lines in a block of fixed size, so a text swap never moves anything: the name (Fraunces), the values
 * (finish and size) and VISUALISATION STUDY with the study code. Placed by TileDesigner inside .td-stage.
 *
 *   <WallLabel name={name} values={values} code={code} phase={intro.phase} line={intro.line} compact={placing} />
 *
 * - While the opening plays, line ("Shaped by you.") holds the name's place and the values line keeps its height,
 *   empty. When line turns null during the timeline the line hands over to the name as in the storyboard
 *   (out 220 ms, the name in 280 ms, the values fade in); when it turns null because the opening was skipped
 *   the hand-over is a 160 ms cross-fade.
 * - A changed value line shows in the accent for 900 ms, then eases back.
 * - compact: the study line only (VISUALISATION STUDY and the code), for placing corners in the photo view.
 * - The label is plain text. A separate polite live region announces the label 600 ms after the name or the
 *   values stop changing (not on the first render, not for the code alone). quiet: the label is aria-hidden and
 *   has no live region, for a page that names and announces the render itself.
 * Class names (td-label, td-name, td-values, td-study, is-compact) match the label layout in tile-designer.css;
 * td-motion.css adds the swap, the accent, the opening and the compact form.
 */
import { useEffect, useLayoutEffect, useRef } from 'react'
import { COPY, fill } from '@/lib/tile-designer/copy'
import type { IntroPhase } from './intro/useFirstLight'
import './td-motion.css'

type Props = { name: string; values: string; code: string; phase: IntroPhase; line: string | null; compact?: boolean; quiet?: boolean; pattern?: string; designer?: string }

const EASE = 'cubic-bezier(.2, .7, .2, 1)'
const EASE_IN = 'cubic-bezier(.4, 0, 1, 1)'
const ACCENT_MS = 900
const ANNOUNCE_MS = 600

const motionOK = () => typeof window !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
const [STUDY_BEFORE, STUDY_AFTER = ''] = COPY.label.study.split('{code}').map(s => fill(s, { tag: COPY.tag }))

export default function WallLabel({ name, values, code, phase, line, pattern, designer, compact = false, quiet = false }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const valuesEl = useRef<HTMLSpanElement>(null)
  const live = useRef<HTMLParagraphElement>(null)
  const seen = useRef({ values, compact })
  const heard = useRef(`${name}\n${values}`)
  const latest = useRef({ name, values, code })
  const hidden = line !== null

  useLayoutEffect(() => { latest.current = { name, values, code } })

  // The value accent: on for 900 ms after a change the visitor can see, then the colour eases back (CSS).
  useEffect(() => {
    if (seen.current.values === values) return
    seen.current.values = values
    const el = valuesEl.current
    if (!el || hidden) return
    el.classList.add('is-changed')
    const id = window.setTimeout(() => el.classList.remove('is-changed'), ACCENT_MS)
    return () => { window.clearTimeout(id); el.classList.remove('is-changed') }
  }, [values, hidden])

  // Screen readers hear the label once the name or the values settle, never on the first render.
  useEffect(() => {
    const key = `${name}\n${values}`
    if (heard.current === key) return
    heard.current = key
    if (hidden) return
    const id = window.setTimeout(() => {
      const l = latest.current, el = live.current
      if (!el) return
      const [finish, ...size] = l.values.split(COPY.label.sep)
      el.textContent = fill(COPY.label.announce, { name: l.name, finish, size: size.join(COPY.label.sep), code: l.code })
    }, ANNOUNCE_MS)
    return () => window.clearTimeout(id)
  }, [name, values, hidden])

  // Entering or leaving the compact form is a quick fade, never a move.
  useEffect(() => {
    if (seen.current.compact === compact) return
    seen.current.compact = compact
    if (motionOK()) root.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'linear' })
  }, [compact])

  return (
    <>
      <div ref={root} className={`td-label${compact ? ' is-compact' : ''}`} data-send={pattern === undefined ? undefined : ''} data-phase={phase} data-line={hidden ? '' : undefined} aria-hidden={quiet || undefined}>
        <span className="td-name"><Swap text={name} cover={line} quick={phase !== 'playing'} /></span>
        <span className="td-values" ref={valuesEl}>{pattern !== undefined ? [pattern, values].filter(Boolean).join(COPY.label.sep) : <Swap text={values} />}</span>
        {designer && <span className="td-designer">{COPY.label.designedBy} <bdi>{designer}</bdi></span>}
        <span className="td-study">{STUDY_BEFORE}<b>{code}</b>{STUDY_AFTER}</span>
      </div>
      {!quiet && <p ref={live} className="td-sr" aria-live="polite" aria-atomic="true" />}
    </>
  )
}

/**
 * One line of the label that swaps its text in place: the old text leaves (opacity, translateY -6px, 220 ms
 * ease-in) from a ghost laid over the line, the new one enters 120 ms later (opacity, translateY 6px, 280 ms).
 * The ghost is filled by hand and never takes space.
 *
 * cover: text shown over the line instead of it (the opening line over the name). The real text is in place,
 * transparent, from the first paint, so the name is never a late paint (it would become the page's largest
 * contentful paint on a phone) and the line's width never moves the values beside it. When cover turns null the
 * cover leaves and the text enters as in a swap, or both cross-fade in 160 ms when quick.
 */
function Swap({ text, cover = null, quick = false }: { text: string; cover?: string | null; quick?: boolean }) {
  const cur = useRef<HTMLSpanElement>(null)
  const ghost = useRef<HTMLSpanElement>(null)
  const last = useRef<string | null>(null)
  const covered = useRef<string | null>(null)
  const coverAnim = useRef<Animation | null>(null)

  // Text changes. Declared before the cover effect, so it still sees whether the line was covered until now.
  useLayoutEffect(() => {
    const c = cur.current, g = ghost.current
    const old = last.current
    last.current = text
    if (!c || !g || old === null || old === text || covered.current !== null) return
    for (const a of [...c.getAnimations(), ...g.getAnimations()]) a.cancel()
    delete g.dataset.text
    if (!motionOK()) return
    g.dataset.text = old
    leave(g, false)
    c.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 280, delay: 120, easing: EASE, fill: 'backwards' })
  }, [text])

  // The cover comes and goes.
  useLayoutEffect(() => {
    const c = cur.current, g = ghost.current
    const was = covered.current
    covered.current = cover
    if (!c || !g || was === cover) return
    for (const a of c.getAnimations()) a.cancel()
    const held = coverAnim.current
    coverAnim.current = null
    if (cover !== null) {
      for (const a of g.getAnimations()) a.cancel()
      g.dataset.text = cover
      c.style.opacity = '0'
      if (was === null && last.current === text && motionOK() && !c.dataset.shown) coverAnim.current = g.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: EASE, fill: 'forwards' })
      return
    }
    c.style.opacity = ''
    c.dataset.shown = '1'
    if (!motionOK()) { held?.cancel(); delete g.dataset.text; return }
    // The line leaves on the animation that brought it in: a fresh animation from full opacity would be a new
    // paint of the line, and the page's largest contentful paint would move to the hand-over.
    if (held) {
      held.effect?.updateTiming(quick ? { duration: 160, easing: 'linear' } : { duration: 220, easing: EASE_IN })
      ;(held.effect as KeyframeEffect | null)?.setKeyframes(quick ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px)' }])
      held.currentTime = 0
      held.onfinish = () => { delete g.dataset.text; held.cancel() }
      held.play()
    } else {
      for (const a of g.getAnimations()) a.cancel()
      leave(g, quick)
    }
    if (quick) c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'linear' })
    else c.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 280, delay: 120, easing: EASE, fill: 'backwards' })
  }, [cover, quick, text])

  return (
    <span className="td-swap">
      <span ref={cur} className="td-swap-cur">{text}</span>
      <span ref={ghost} className="td-swap-ghost" aria-hidden="true" />
    </span>
  )
}

function leave(g: HTMLSpanElement, quick: boolean) {
  const out = quick
    ? g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'linear', fill: 'forwards' })
    : g.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px)' }], { duration: 220, easing: EASE_IN, fill: 'forwards' })
  out.onfinish = () => { delete g.dataset.text; out.cancel() }
}
