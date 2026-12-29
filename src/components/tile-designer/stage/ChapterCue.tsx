import { useEffect, useState } from 'react'
import { STAGE_COPY as words } from '@/lib/tile-designer/copyRound2'
import { CHAPTERS, type ChapterId } from './chapters'

/** The way to the next chapter. While something here waits for the visitor's yes, that is the action instead. */
export default function ChapterCue({ active, jump, confirm }: {
  active: ChapterId; jump: (id: ChapterId) => void; confirm?: { label: string; run: () => void } | null
}) {
  const next = CHAPTERS[CHAPTERS.findIndex(c => c.id === active) + 1]
  const [hint, setHint] = useState(active === 'shape')
  useEffect(() => {
    const dismiss = () => setHint(false)
    if (window.scrollY > 0) dismiss()
    window.addEventListener('scroll', dismiss, { once: true, passive: true })
    return () => window.removeEventListener('scroll', dismiss)
  }, [])

  if (confirm) {
    return (
      <div className="td-cue td-cue-confirm">
        <button type="button" className="td-primary" onClick={confirm.run}>{confirm.label}</button>
      </div>
    )
  }
  return next && (
    <div className="td-cue">
      <button type="button" className="td-advance" onClick={e => { /* not the second half of a double tap on the confirm button */ if (e.detail < 2) jump(next.id) }}>
        <svg width="16" height="20" viewBox="0 0 16 20" fill="none" stroke="currentColor" aria-hidden="true">
          <path d="M8 1v17M1 11l7 7 7-7" />
        </svg>
        {hint && <span>{words.scroll}</span>}
        {next.label}
      </button>
    </div>
  )
}
