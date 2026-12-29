import type { Ref } from 'react'
import { COPY } from '@/lib/tile-designer/copy'
import { STAGE_COPY as words } from '@/lib/tile-designer/copyRound2'
import { CHAPTERS, type ChapterId } from './chapters'

const number = (i: number) => String(i + 1).padStart(2, '0')

export default function ChapterIndex({ barRef, active, jump, sent }: {
  barRef: Ref<HTMLElement>; active: ChapterId; jump: (id: ChapterId) => void; sent: boolean
}) {
  const current = CHAPTERS.findIndex(c => c.id === active)
  return (
    <nav ref={barRef} className="td-index" aria-label={words.chapters}>
      <label className="td-index-picker">
        <span aria-hidden="true">{number(current)} / {number(CHAPTERS.length - 1)}</span>
        <span aria-hidden="true">{CHAPTERS[current].label}</span>
        <svg width="12" height="8" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1l5 5 5-5" fill="none" stroke="currentColor" /></svg>
        <select aria-label={words.chapters} value={active} onChange={e => jump(e.target.value as ChapterId)}>
          {CHAPTERS.map((c, i) => <option key={c.id} value={c.id}>{number(i)} {c.id==='photo'?'📷 ':''}{c.label}</option>)}
        </select>
      </label>
      {active!=='photo' && <button type="button" className="td-primary" onClick={() => jump('send')}>
        {sent ? COPY.stepValues.sent : words.send}
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" aria-hidden="true"><path d="M1 7h12M7 1l6 6-6 6" /></svg>
      </button>}
      {active==='photo' && <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M2 7h5l2-3h6l2 3h5v13H2Z"/><circle cx="12" cy="13" r="4"/></svg>}
      <div className="td-progress" aria-hidden="true">{CHAPTERS.map((c, i) => <span key={c.id} className={i <= current ? 'is-past' : undefined} />)}</div>
    </nav>
  )
}
