'use client'

/**
 * One small action that hands the design link on before anything is sent: copy it on a desktop, or open the
 * phone's share sheet (to send it to a client or a partner). The link carries the design only, never a photo.
 * If the clipboard is blocked, the link shows in a field, selected, to copy by hand.
 */
import { useEffect, useRef, useState } from 'react'
import { COPY } from '@/lib/tile-designer/copy'

type Props = { getLink: () => string; note?: string; className?: string; /** The main action of its group. */ primary?: boolean; /** A second action beside the link, such as saving the card. */ children?: React.ReactNode }

const canShare = () => typeof navigator !== 'undefined' && typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true } catch { /* try the old way */ }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.cssText = 'position:fixed;inset-block-start:0;opacity:0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch { return false }
}

export default function ShareLink({ getLink, note, className, primary, children }: Props) {
  // The designer only renders in the browser (no server render), so this is read once, at the first render.
  const [share] = useState(canShare)
  const [done, setDone] = useState(false)
  const [manual, setManual] = useState('')
  const timer = useRef(0)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  useEffect(() => { if (manual) field.current?.select() }, [manual])

  const run = async () => {
    const link = getLink()
    if (!link) return
    if (share) {
      try { await navigator.share({ title: COPY.shareLink.title, url: link }); return } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return
      }
    }
    if (await copyText(link)) {
      setDone(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setDone(false), 3000)
    } else setManual(link)
  }

  return (
    <div className={`td-share ${className ?? ''}`}>
      {note && <p className="td-note">{note}</p>}
      <div className="td-share-actions">
        <button type="button" className={primary ? 'td-primary' : 'td-ghost'} onClick={run}>{done ? COPY.shareLink.copied : share ? COPY.shareLink.share : COPY.shareLink.copy}</button>
        {children}
      </div>
      {manual && (
        <label className="td-field">
          <span className="td-field-label">{COPY.shareLink.manual}</span>
          <input ref={field} readOnly value={manual} onFocus={e => e.currentTarget.select()} className="td-input td-input-link" />
        </label>
      )}
      <p className="td-sr" aria-live="polite">{done ? COPY.shareLink.copied : ''}</p>
    </div>
  )
}
