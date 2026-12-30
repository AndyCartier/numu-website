'use client'

import { useId, useState, type ReactNode } from 'react'

export function roomy() {
  return typeof window !== 'undefined' && window.matchMedia('(min-width: 900px) and (min-height: 800px)').matches
}

type OptionsProps = {
  label: string
  count: number
  value: string
  children: ReactNode
  initial?: boolean
  open?: boolean
  onOpen?: (open: boolean) => void
}

export function Options({ label, count, value, children, initial, open, onOpen }: OptionsProps) {
  const id = useId()
  const [expanded, setExpanded] = useState(() => initial ?? roomy())
  const shown = open ?? expanded
  function toggle(button: HTMLButtonElement) {
    (onOpen ?? setExpanded)(!shown)
    // A row near the bottom edge should reveal its first controls above the sticky cue.
    if (!shown && button.getBoundingClientRect().bottom > window.innerHeight - 210) {
      requestAnimationFrame(() => {
        const row = button.getBoundingClientRect()
        const top = parseFloat(getComputedStyle(button).scrollMarginTop) || 0
        const end = button.parentElement!.getBoundingClientRect().bottom
        const distance = Math.min(row.top - top, end - window.innerHeight + 80)
        if (distance > 0) window.scrollBy({
          top: distance,
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
        })
      })
    }
  }
  return (
    <div className="td-options">
      <button type="button" aria-expanded={shown} aria-controls={id} onClick={e => toggle(e.currentTarget)}>
        <span>{label}, {count}</span>
        {!shown && <span className="td-current">{value}</span>}
        <span aria-hidden="true">{shown ? '−' : '+'}</span>
      </button>
      <div hidden={!shown} id={id} className="td-option-body">{children}</div>
    </div>
  )
}

// Keep the snapshot local to this chapter, even when another chapter is reset.
export function Reset({ apply, disabled }: { apply: () => () => void; disabled?: boolean }) {
  const [undo, setUndo] = useState<(() => void) | null>(null)
  return <div className="td-reset">
    {undo && <button type="button" disabled={disabled} onClick={() => { undo(); setUndo(null) }}>Undo</button>}
    <button type="button" disabled={disabled} onClick={() => {
      const restore = apply()
      setUndo(() => restore)
    }}>Reset</button>
  </div>
}
