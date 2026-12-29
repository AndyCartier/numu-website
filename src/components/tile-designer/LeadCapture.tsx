'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { COPY as ALL, fill } from '@/lib/tile-designer/copy'
import { LEAD_CHANGES_BEFORE_OFFER, LEAD_CHANGE_GAP_MS, LEAD_FLAGS } from '@/lib/tile-designer/leadFlags'
import { LEAD_ROLES, sheetLink, type PackWall } from '@/lib/tile-designer/leadPack'
import { designLink, encodeDesign } from '@/lib/tile-designer/share'
import type { TileDesign } from '@/lib/tile-designer/types'
import { PACK_COPY } from '@/lib/tile-designer/copyRound2'
import ShareLink from './ShareLink'
import './lead.css'

/**
 * "Email me my design": the light capture. Offered only after the visitor has put work in (the Room step, or after a
 * few separate changes), always inline in the panel, never over the tile, never blocking a step. Email is the only
 * field asked for; name and role are optional. Only the design and its tone counts are sent: the server draws the
 * tile itself, and no picture (least of all the visitor's own photo) leaves the browser.
 */

const COPY = ALL.lead

export type LeadPack = { design: TileDesign; wall: PackWall | null }
export type LeadSent = { key: string; email: string; sent: boolean; link: string; sheet: string | null }

/** Lead state kept by the designer, so the offer and its sent state agree across steps. */
export function useLeadOffer(design: TileDesign) {
  const [changes, setChanges] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const [sent, setSent] = useState<LeadSent | null>(null)
  const [lastEmail, setLastEmail] = useState('')
  const first = useRef(design)
  // A change counts once the design has been still for a moment, so a slider drag counts once.
  useEffect(() => {
    if (design === first.current) return
    const t = window.setTimeout(() => setChanges(c => c + 1), LEAD_CHANGE_GAP_MS)
    return () => window.clearTimeout(t)
  }, [design])
  const key = encodeDesign(design)
  return {
    /** The one-line offer may show (Shape, Size, Finish). Once shown it stays, so its sent state stays in sight. */
    nudge: LEAD_FLAGS.emailMyDesign && LEAD_FLAGS.offerAfterChanges && !dismissed && changes >= LEAD_CHANGES_BEFORE_OFFER,
    dismiss: () => setDismissed(true),
    /** The pack for this exact design has gone out (a later change offers it again). */
    sent: sent && sent.key === key ? sent : null,
    /** The address used last time, to fill the form for a later version. */
    lastEmail,
    onSent: (s: LeadSent) => { setSent(s); setLastEmail(s.email) },
  }
}
export type LeadOffer = ReturnType<typeof useLeadOffer>

type Props = {
  offer: LeadOffer
  /** 'full' opens with the form; 'nudge' and 'alt' start as one line that opens it. */
  variant: 'full' | 'nudge' | 'alt'
  getPack: () => Promise<LeadPack>
  getCard: () => Promise<string>
  card: { key: string; code: string; name: string; values: string }
  /** The room on screen (or last seen) and its light, for the sheet's own room render. */
  room: { room: string | null; light: string | null }
  onToBrief?: () => void
}

export default function LeadCapture({ offer, variant, getPack, getCard, card, room, onToBrief }: Props) {
  const id = useId()
  const [open, setOpen] = useState(variant === 'full')
  const [status, setStatus] = useState<'idle' | 'sending' | 'error'>('idle')
  const [error, setError] = useState('')
  const [emailError, setEmailError] = useState('')
  const emailRef = useRef<HTMLInputElement>(null)
  const doneRef = useRef<HTMLHeadingElement>(null)
  const opened = useRef(false)
  const justSent = useRef(false)
  const sent = offer.sent

  // Opening the one-line offer moves focus to the email field; a sent pack moves focus to its result.
  useEffect(() => { if (open && opened.current) emailRef.current?.focus() }, [open])
  useEffect(() => { if (sent && justSent.current) { justSent.current = false; doneRef.current?.focus() } }, [sent])

  const [cardUrl, setCardUrl] = useState<{ key: string; url: string } | null>(null)
  useEffect(() => {
    if (!open) return
    let alive = true
    getCard().then(url => { if (alive) setCardUrl({ key: card.key, url }) }).catch(() => {})
    return () => { alive = false }
  }, [open, getCard, card.key])
  const cardReady = cardUrl && cardUrl.key === card.key ? cardUrl.url : null

  if (sent) {
    return (
      <section className="td-lead is-done" aria-labelledby={`${id}-done`}>
        <h2 className="td-lead-title" id={`${id}-done`} ref={doneRef} tabIndex={-1}>{sent.sent ? fill(COPY.sent, { email: sent.email }) : COPY.sentNoEmail}</h2>
        {sent.sent && <p className="td-note">{COPY.junk}</p>}
        {/* Everything the email holds is here too, so nothing depends on it arriving. */}
        <label className="td-field">
          <span className="td-field-label">{COPY.linkLabel}</span>
          <input readOnly value={sent.link} onFocus={e => e.currentTarget.select()} className="td-input td-input-link" />
        </label>
        <ShareLink getLink={() => sent.link}>
          {sent.sheet && <a className="td-ghost" href={sent.sheet} target="_blank" rel="noopener">{PACK_COPY.open}</a>}
        </ShareLink>
        {onToBrief && <p className="td-note">{COPY.toBrief}</p>}
        {onToBrief && <div className="td-lead-actions"><button type="button" className="td-ghost" onClick={onToBrief}>{COPY.toBriefBtn}</button></div>}
      </section>
    )
  }

  if (!open) {
    return (
      <div className={`td-lead-line${variant === 'alt' ? ' is-alt' : ''}`}>
        <p className="td-note">{variant === 'alt' ? COPY.sendAlt : COPY.nudge}</p>
        <div className="td-lead-actions">
          <button type="button" className="td-ghost" onClick={() => { opened.current = true; setOpen(true) }}>{variant === 'alt' ? COPY.title : COPY.nudgeOpen}</button>
          {variant === 'nudge' && <button type="button" className="td-lead-quiet" onClick={offer.dismiss}>{COPY.notNow}</button>}
        </div>
      </div>
    )
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (status === 'sending') return
    const form = new FormData(event.currentTarget)
    const get = (k: string) => String(form.get(k) ?? '').trim()
    const email = get('email')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setEmailError(COPY.needEmail); emailRef.current?.focus(); return }
    setEmailError(''); setStatus('sending'); setError('')
    try {
      const pack = await getPack()
      // No images: the server draws the tile from the design itself.
      const payload = { email, name: get('name'), role: get('role'), website: get('website'), design: pack.design, wall: pack.wall, room: room.room, light: room.light }
      const response = await fetch('/api/tile-lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      if (response.ok) {
        const r = await response.json().catch(() => ({}))
        const origin = window.location.origin
        justSent.current = true
        offer.onSent({ key: encodeDesign(pack.design), email, sent: r.sent === true, link: designLink(pack.design, origin), sheet: LEAD_FLAGS.designSheet ? sheetLink(pack.design, origin, room) : null })
        setStatus('idle')
        return
      }
      const result = await response.json().catch(() => ({}))
      setError(response.status === 429 ? COPY.failTooMany : response.status === 400 && typeof result.error === 'string' ? result.error : COPY.fail)
      setStatus('error')
    } catch {
      setError(COPY.fail)
      setStatus('error')
    }
  }

  const opt = <span className="td-field-opt">{COPY.optional}</span>
  return (
    <form className="td-lead" onSubmit={submit} noValidate aria-busy={status === 'sending'} aria-labelledby={`${id}-title`}>
      <div className="td-lead-head">
        {cardReady
          // eslint-disable-next-line @next/next/no-img-element
          ? <img className="td-lead-card" src={cardReady} alt="" width={64} height={80} decoding="async" />
          : <span className="td-lead-card is-pending" aria-hidden="true" />}
        <div>
          <h2 className="td-lead-title" id={`${id}-title`}>{COPY.title}</h2>
          <p className="td-note">{COPY.intro}</p>
        </div>
      </div>
      <label className="td-field">
        <span className="td-field-label">{COPY.email}</span>
        <input ref={emailRef} required type="email" name="email" autoComplete="email" inputMode="email" maxLength={254} defaultValue={offer.lastEmail} className="td-input"
          aria-invalid={emailError ? true : undefined} aria-describedby={emailError ? `${id}-email-err` : undefined} />
        {emailError && <span id={`${id}-email-err`} className="td-field-err">{emailError}</span>}
      </label>
      <div className="td-form-pair">
        <label className="td-field">
          <span className="td-field-label">{COPY.name} {opt}</span>
          <input name="name" autoComplete="name" maxLength={120} className="td-input" />
        </label>
        <label className="td-field">
          <span className="td-field-label">{COPY.role} {opt}</span>
          <select name="role" defaultValue="" className="td-input">
            <option value="">{COPY.select}</option>
            {LEAD_ROLES.map(r => <option key={r}>{r}</option>)}
          </select>
        </label>
      </div>
      <input tabIndex={-1} autoComplete="off" name="website" className="hidden" aria-hidden="true" />
      <button className="td-primary td-lead-send" aria-disabled={status === 'sending' ? true : undefined}
        aria-describedby={`${id}-consent`}>{status === 'sending' ? `${COPY.sending}…` : COPY.send}</button>
      <p id={`${id}-consent`} className="td-note td-note-small">{COPY.consent} <a href="/privacy" target="_blank" rel="noopener">{COPY.privacy}</a></p>
      <p aria-live="polite" className="td-sr">{status === 'sending' ? `${COPY.sending}…` : ''}</p>
      {status === 'error' && <div role="alert" className="td-alert"><p>{error}</p></div>}
    </form>
  )
}
