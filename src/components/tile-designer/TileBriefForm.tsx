'use client'

import { useTileTracker } from './TileAnalytics'
import { Options, Reset } from './Options'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { COPY as ALL, fill } from '@/lib/tile-designer/copy'
import { trackLead } from '@/lib/analytics'
import { NUMU_NAP } from '@/lib/siteFacts'
import { compressDataUrl } from '@/lib/tile-designer/compressImage'
import type { LinkView } from '@/lib/tile-designer/linkView'
import { BRIEF_OPTIONS, designLink } from '@/lib/tile-designer/share'
import type { MouldReport, TileBriefPayload, TileDesign } from '@/lib/tile-designer/types'
import { DESIGN_TERMS_PATH, DESIGN_TERMS_VERSION } from '@/lib/tile-designer/designTerms'
import ShareLink from './ShareLink'

type DesignParts = {
  design: TileDesign
  mould: MouldReport
  finishMap: TileBriefPayload['finishMap']
  images: { tile: string; room: string }
  photo: string | null
}

type Props = {
  /** Pass the photo the visitor agreed to attach, or null: without it no photo or render of it is included. */
  getDesignParts: (consentedPhotoId: number | null) => Promise<DesignParts>
  /** The specimen card (JPEG data URL), made once per study code. */
  getCard: () => Promise<string>
  /** key: the full design identity the card was made for (the short code can repeat across designs). */
  card: { code: string; key: string; name: string; values: string }
  /** The loaded wall photo (null when none); the attach box resets when it changes. */
  photoId: number | null
  /** The photo's corners are confirmed, so there is a picture of the tiles on it (sent only with the tick). */
  photoOnWall?: boolean
  /** A small copy of the loaded photo, shown beside the tick. It never leaves the device by itself. */
  getThumb?: () => Promise<string | null>
  /** The way back to a photo that is not on the stage. */
  backToPhoto?: React.ReactNode
  /** The chosen room is still rendering ('waiting') or could not load ('failed'); null when nothing is pending. */
  room?: 'waiting' | 'failed' | null
  /** The link to the design on screen, offered before sending so it can be checked with someone first. */
  shareLink?: () => string
  /** The wall, fit, room and light that go with the link. */
  view?: LinkView
  packLink?: React.ReactNode
  /** The wall typed in the Size step, in mm; left out when it was never changed. */
  wallMm?: readonly [number, number]
  onName?: (name: string) => void
  onSent?: () => void
  className?: string
}

const COPY = ALL.brief

// Total image budget (JSON characters) so the whole request stays under the 4 MB server limit.
const IMAGE_BUDGET = 3_300_000
const STEPS: [number, number][] = [[1600, 0.82], [1300, 0.74], [1000, 0.66], [800, 0.58], [640, 0.5]]

type Need = 'name' | 'email' | 'location'
type Errors = Partial<Record<Need | 'terms', string>>
const NEED: Need[] = ['name', 'email', 'location']
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/** The one rule per required field, used on Send and, kindly, while typing. */
const problem = (k: Need, v: string) => (k === 'email' ? (EMAIL.test(v) ? '' : COPY.needEmail) : v ? '' : k === 'name' ? COPY.needName : COPY.needLocation)

/** The answer that fits the wall typed in the Size step; none when it was never set. */
function wallOption(mm: Props['wallMm']): string {
  if (!mm) return ''
  const m2 = mm[0] * mm[1] / 1e6
  return BRIEF_OPTIONS.wallSize[m2 < 5 ? 0 : m2 <= 15 ? 1 : m2 <= 40 ? 2 : 3]
}

const shortLabels: Record<string, string> = {
  'Under 5 m²': '< 5', '5 to 15 m²': '5–15', '15 to 40 m²': '15–40', 'Over 40 m²': '> 40', 'Not sure yet': 'Unsure',
  Exploring: 'Just exploring', 'Within 3 months': 'Within 3\u00a0months', 'Within 6 months': 'Within 6\u00a0months',
}

function BriefChoices({ name, value, choose }: {
  name: 'wallSize' | 'timing'
  value: string
  choose: (value: string) => void
}) {
  return (
    <fieldset className="td-brief-choices">
      <legend className="td-field-label">
        {COPY[name]}{name === 'wallSize' && ' (m²)'} <span className="td-field-opt">{COPY.optional}</span>
      </legend>
      <div>
        {BRIEF_OPTIONS[name].map(option => {
          const selected = value === option
          return (
            <label key={option} className={`td-chip${selected ? ' is-on' : ''}`}>
              <input type="radio" name={name} value={option} checked={selected}
                aria-label={option === 'Exploring' ? shortLabels[option] : option}
                onChange={() => { if (!selected) choose(option) }}
                onKeyDown={event => {
                  if (event.key === ' ' && selected) {
                    event.preventDefault()
                    choose('')
                  }
                }}
                onClick={() => { if (selected) choose('') }} />
              {shortLabels[option] ?? option}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

export default function TileBriefForm({ getDesignParts, getCard, card, photoId, photoOnWall = false, getThumb, backToPhoto, room = null, shareLink, view, packLink, wallMm, onName, onSent, className }: Props) {
  const trackTile = useTileTracker()
  const id = useId()
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [errors, setErrors] = useState<Errors>({})
  const [error, setError] = useState('')
  const [fallback, setFallback] = useState('')
  const [link, setLink] = useState('')
  const [sentTo, setSentTo] = useState('')
  const [copySent, setCopySent] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const [filled, setFilled] = useState(0)
  const countDetails = () => {
    const data = new FormData(formRef.current!)
    setFilled(['projectType', 'company', 'phone', 'message'].filter(k => data.get(k)).length)
  }
  // The tick belongs to the photo it was given for: another photo starts without it.
  const [ticked, setTicked] = useState<number | null>(null)
  const attached = photoId !== null && ticked === photoId
  // Never ticked in advance: the first is needed to send, the second is the visitor's choice.
  const [terms, setTerms] = useState(false)
  const [mayShow, setMayShow] = useState(false)
  // The wall set in Size answers this question until the visitor picks something else.
  const [wallSize, setWallSize] = useState<string | null>(null)
  const [timing, setTiming] = useState('')
  const [thumb, setThumb] = useState<{ id: number; url: string } | null>(null)
  const readThumb = useEffectEvent(() => getThumb?.() ?? Promise.resolve(null))
  useEffect(() => {
    if (photoId === null) return
    let alive = true
    readThumb().then(url => { if (alive && url) setThumb({ id: photoId, url }) }).catch(() => {})
    return () => { alive = false }
  }, [photoId])
  const keepRef = useRef<HTMLParagraphElement>(null)
  const thanksRef = useRef<HTMLHeadingElement>(null)
  // Once sent, the thanks line takes focus so keyboard and screen reader users land on the result.
  // The heading is scrolled into sight below the site bar (on a phone it would otherwise sit under the picture).
  useEffect(() => {
    const h = thanksRef.current
    if (status !== 'sent' || !h) return
    h.focus({ preventScroll: true })
    const r = h.getBoundingClientRect(), top = parseFloat(getComputedStyle(h).scrollMarginTop) || 0
    if (r.top < top || r.bottom > window.innerHeight) h.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }, [status])
  // A failed send does the same for its message: it sits below Send, often under the panel's edge.
  const alertRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const a = alertRef.current
    if (status !== 'error' || !a) return
    a.focus({ preventScroll: true })
    a.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }, [status])
  // The card the visitor is about to send, made when Send opens (and again if the design changes).
  const [cardUrl, setCardUrl] = useState<{ key: string; url: string } | null>(null)
  useEffect(() => {
    let alive = true
    // A beat after the last change: the form is often mounted while a slider is still moving.
    const timer = window.setTimeout(() => {
      getCard().then(url => { if (alive) setCardUrl({ key: card.key, url }) }).catch(() => {})
    }, 400)
    return () => { alive = false; window.clearTimeout(timer) }
  }, [getCard, card.key])
  const cardAlt = fill(COPY.cardAlt, { name: card.name, values: card.values, code: card.code })
  const cardReady = cardUrl && cardUrl.key === card.key ? cardUrl.url : null
  const cardImg = (cls: string, w: number, h: number) => cardReady
    // eslint-disable-next-line @next/next/no-img-element
    ? <img className={cls} src={cardReady} alt={cardAlt} width={w} height={h} decoding="async" />
    : <span className={`${cls} is-pending`} role="img" aria-label={COPY.cardPending} />

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (status === 'sending' || room === 'waiting') return
    const form = new FormData(event.currentTarget)
    const get = (k: string) => String(form.get(k) ?? '').trim()
    const values = {
      name: get('name'), email: get('email'), company: get('company'), phone: get('phone'), projectType: get('projectType'),
      location: get('location'), wallSize: get('wallSize'), timing: get('timing'), message: get('message'), website: get('website'),
    }
    const attachPhoto = attached

    const found: Errors = {}
    for (const k of NEED) { const p = problem(k, values[k]); if (p) found[k] = p }
    if (!terms) found.terms = COPY.needTerms
    setErrors(found)
    if (Object.keys(found).length) {
      const first = NEED.find(k => found[k]) ?? 'terms'
      if (first) (event.currentTarget.elements.namedItem(first) as HTMLElement | null)?.focus()
      return
    }

    setStatus('sending'); setError(''); setFallback('')
    let shareLink = ''
    try {
      const parts = await getDesignParts(attachPhoto ? photoId : null)
      shareLink = designLink(parts.design, window.location.origin, view)
      setLink(shareLink)
      const opt = (label: string, v: string) => (v ? [`${label}: ${v}`] : [])
      const summary = [
        ...opt('Project', values.projectType), `Location: ${values.location}`, ...opt('Wall', values.wallSize),
        ...opt('Timing', values.timing), ...opt('Company', values.company), ...opt('Phone', values.phone),
        '', values.message, '', `My design: ${shareLink}`, '', values.name, values.email,
      ].join('\n')
      setFallback(`mailto:${NUMU_NAP.email}?subject=${encodeURIComponent(`${COPY.mailSubject}: ${values.name}`)}&body=${encodeURIComponent(summary)}`)

      let images: TileBriefPayload['images'] | null = null
      for (const [side, quality] of STEPS) {
        const tile = await compressDataUrl(parts.images.tile, side, quality)
        const room = await compressDataUrl(parts.images.room, side, quality)
        const photo = attachPhoto && parts.photo ? await compressDataUrl(parts.photo, side, quality, false) : undefined
        images = { tile, room, ...(photo ? { photo } : {}) }
        if (tile.length + room.length + (photo?.length ?? 0) <= IMAGE_BUDGET) break
      }
      if (!images) throw new Error('No images')

      const payload: TileBriefPayload = {
        ...values, design: parts.design, designLink: shareLink, mould: parts.mould, finishMap: parts.finishMap, images, attachPhoto: attachPhoto && !!images.photo, termsAccepted: terms, designTerms: DESIGN_TERMS_VERSION, mayShow, wallMm, view,
      }
      const response = await fetch('/api/tile-brief', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      if (response.ok) {
        const r = await response.json().catch(() => ({}))
        if (r?.ok === true) trackTile('tile_form', 'brief', 'sent')
        setCopySent(r.copySent === true); setSentTo(values.email); setStatus('sent'); onSent?.()
        // copySent is only in the answer when a real brief was accepted (not for the honeypot).
        if (typeof r.copySent === 'boolean') {
          try { trackLead('project', 'tile-designer') } catch { /* A blocked tag cannot undo a successful brief. */ }
        }
        return
      }
      const result = await response.json().catch(() => ({}))
      setError(response.status === 429 ? COPY.failTooMany : response.status === 400 && typeof result.error === 'string' ? result.error : COPY.failTitle)
      setStatus('error')
    } catch {
      setError(COPY.failTitle)
      setStatus('error')
    }
  }

  if (status === 'sent') {
    return (
      <div className={`td-done ${className ?? ''}`} data-lightbox="off">
        <h2 className="td-h2" ref={thanksRef} tabIndex={-1}>{COPY.thanks}</h2>
        <p className="td-lede">{fill(COPY.thanksReply, { email: sentTo })}{copySent && ` ${COPY.thanksNote}`}</p>
        <div className="td-send-head">
          {cardImg('td-card-thumb', 128, 160)}
          <div>
            <p className="td-note">{COPY.shareNext} {!copySent && COPY.thanksNoteNoCopy}</p>
            <ShareLink getLink={() => link} primary>
              {packLink}
              {cardReady && <a className="td-ghost" href={cardReady} download={fill(COPY.cardFile, { code: card.code })}>{COPY.saveCard}</a>}
            </ShareLink>
          </div>
        </div>
        <label className="td-field">
          <span className="td-field-label">{COPY.linkLabel}</span>
          <input readOnly value={link} onFocus={e => e.currentTarget.select()} className="td-input td-input-link" />
        </label>
      </div>
    )
  }

  // Kind checks: an error goes as soon as the field is right; a wrong email shows on leaving the field, never an
  // empty one (the visitor may simply not be there yet).
  const onInput = (k: Need) => (e: React.FormEvent<HTMLInputElement>) => {
    if (k === 'name') onName?.(e.currentTarget.value.trim())
    if (errors[k] && !problem(k, e.currentTarget.value.trim())) setErrors(x => ({ ...x, [k]: undefined }))
  }
  const onBlurEmail = (e: React.FocusEvent<HTMLInputElement>) => {
    const v = e.currentTarget.value.trim()
    if (v && problem('email', v)) setErrors(x => ({ ...x, email: COPY.needEmail }))
  }
  // Enter moves on to the next empty required field, and sends from the last one.
  const onEnter = (k: Need) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
    const form = e.currentTarget.form
    const next = NEED.slice(NEED.indexOf(k) + 1).map(n => form?.elements.namedItem(n) as HTMLInputElement | null).find(el => el && !el.value.trim())
    if (next) { e.preventDefault(); next.focus() }
  }

  const err = (key: keyof Errors) => errors[key] ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-${key}-err` } : {}
  const fieldError = (key: keyof Errors) => errors[key] ? <span id={`${id}-${key}-err`} className="td-field-err">{errors[key]}</span> : null
  const opt = <span className="td-field-opt">{COPY.optional}</span>

  return (
    <>
    <form onFocus={e => {
      if (e.target.matches('input[name]:not([aria-hidden]), select[name], textarea[name]')) trackTile('tile_form', 'brief', 'opened')
    }} ref={formRef} onSubmit={submit} noValidate aria-busy={status === 'sending'} aria-describedby={`${id}-note`} aria-labelledby={`${id}-title`} className={`td-form ${className ?? ''}`}>
      <div className="td-send-head">
        {cardImg('td-card-thumb', 128, 160)}
        <div>
          <h2 className="td-h2" id={`${id}-title`}>{COPY.title}</h2>
          <Reset disabled={status === 'sending'} apply={() => {
            const form = formRef.current!
            const data = new FormData(form)
            form.reset()
            setWallSize(null)
            setTiming('')
            setTicked(null)
            setTerms(false)
            setMayShow(false)
            setFilled(0)
            setErrors({})
            setStatus('idle')
            onName?.('')
            return () => {
              data.forEach((value, key) => {
                const field = form.elements.namedItem(key)
                if (field && 'value' in field && !['attachPhoto', 'terms', 'mayShow'].includes(key) && typeof value === 'string') field.value = value
              })
              setWallSize(wallSize)
              setTiming(timing)
              setTicked(ticked)
              setTerms(terms)
              setMayShow(mayShow)
              setFilled(filled)
              onName?.(String(data.get('name') ?? '').trim())
            }
          }} />
        </div>
      </div>

      {shareLink && packLink && <p className="td-note">{COPY.keepFirst} <button type="button" style={{ minBlockSize: 44, textDecoration: 'underline', textUnderlineOffset: '3px' }}
        onClick={() => keepRef.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })}>{COPY.keepJump}</button></p>}
      <p className="td-note">{COPY.sample}</p>

      <label className="td-field">
        <span className="td-field-label">{COPY.name}</span>
        <input required name="name" autoComplete="name" autoCapitalize="words" enterKeyHint="next" maxLength={120} className="td-input" onInput={onInput('name')} onKeyDown={onEnter('name')} {...err('name')} />
        {fieldError('name')}
      </label>
      <label className="td-field">
        <span className="td-field-label">{COPY.email}</span>
        <input required type="email" name="email" autoComplete="email" inputMode="email" autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="next" maxLength={254} className="td-input" onInput={onInput('email')} onBlur={onBlurEmail} onKeyDown={onEnter('email')} {...err('email')} />
        {fieldError('email')}
      </label>
      <label className="td-field">
        <span className="td-field-label">{COPY.location}</span>
        <input required name="location" autoComplete="address-level2" enterKeyHint="send" maxLength={120} className="td-input" onInput={onInput('location')} onKeyDown={onEnter('location')} {...err('location')} />
        {fieldError('location')}
      </label>

      <BriefChoices name="wallSize" value={wallSize ?? wallOption(wallMm)} choose={setWallSize} />
      <BriefChoices name="timing" value={timing} choose={setTiming} />

      <Options label="Project details" count={4} value={`${filled} filled`}>
      <div className="td-form-more" onChange={countDetails}>
        <label className="td-field">
          <span className="td-field-label">{COPY.projectType} {opt}</span>
          <select name="projectType" defaultValue="" className="td-input">
            <option value="">{COPY.select}</option>
            {BRIEF_OPTIONS.projectType.map(o => <option key={o}>{o}</option>)}
          </select>
        </label>
        <label className="td-field">
          <span className="td-field-label">{COPY.company} {opt}</span>
          <input name="company" autoComplete="organization" maxLength={120} className="td-input" />
        </label>
      <label className="td-field">
        <span className="td-field-label">{COPY.phone} {opt}</span>
        <input name="phone" type="tel" autoComplete="tel" maxLength={40} className="td-input" />
      </label>
      <label className="td-field">
        <span className="td-field-label">{COPY.message} {opt}</span>
        <textarea name="message" rows={3} maxLength={2000} placeholder={COPY.messagePlaceholder} className="td-input" />
      </label>
      </div>

      </Options>

      {photoId !== null && (
        <div className="td-check-wrap">
          <div className="td-attach">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {thumb?.id === photoId ? <img className="td-attach-thumb" src={thumb.url} alt={COPY.photoAlt} decoding="async" /> : <span className="td-attach-thumb" />}
            <div>
              <label className="td-check">
                <input type="checkbox" name="attachPhoto" checked={attached} onChange={e => setTicked(e.currentTarget.checked ? photoId : null)} aria-describedby={`${id}-attach`} />
                <span>{COPY.attach}</span>
              </label>
              <p className="td-note" id={`${id}-attach`}>{photoOnWall ? (attached ? COPY.attachOn : COPY.attachOff) : attached ? COPY.attachOnPlain : COPY.attachOffPlain}</p>
            </div>
          </div>
          {backToPhoto}
        </div>
      )}

      <div className="td-check-wrap">
        <div>
          <label className="td-check">
            <input type="checkbox" name="terms" required checked={terms} aria-invalid={errors.terms ? true : undefined}
              aria-describedby={`${id}-terms${errors.terms ? ` ${id}-terms-err` : ''}`}
              onChange={e => { setTerms(e.currentTarget.checked); if (e.currentTarget.checked) setErrors(x => ({ ...x, terms: undefined })) }} />
            <span>{COPY.terms} <a href={DESIGN_TERMS_PATH} target="_blank" rel="noopener" style={{ textDecoration: 'underline', textUnderlineOffset: '3px' }}>{COPY.termsLink}</a>.</span>
          </label>
          <p className="td-note" id={`${id}-terms`}>{COPY.termsNote}</p>
          {fieldError('terms')}
        </div>
        <div>
          <label className="td-check">
            <input type="checkbox" name="mayShow" checked={mayShow} aria-describedby={`${id}-show`} onChange={e => setMayShow(e.currentTarget.checked)} />
            <span>{COPY.show} {opt}</span>
          </label>
          <p className="td-note" id={`${id}-show`}>{COPY.showNote}</p>
        </div>
      </div>

      <input tabIndex={-1} autoComplete="off" name="website" className="hidden" aria-hidden="true" />

      <div className="td-send-foot">
        <p className="td-note">{COPY.intro}</p>
        <button className="td-primary td-send-btn" disabled={status === 'sending' || room === 'waiting'} aria-describedby={room ? `${id}-room` : undefined}>{status === 'sending' ? `${COPY.sending}…` : COPY.send}</button>
        {room && <p id={`${id}-room`} className="td-note td-note-small" role="status">{room === 'waiting' ? COPY.waitRoom : COPY.roomFailed}</p>}
        <p id={`${id}-note`} className="td-note td-note-small">{!attached ? COPY.note : photoOnWall ? COPY.notePhoto : COPY.notePhotoPlain}</p>
      </div>

      <p aria-live="polite" className="td-sr">{status === 'sending' ? `${COPY.sending}…` : ''}</p>
      {status === 'error' && (
        <div role="alert" className="td-alert" ref={alertRef} tabIndex={-1}>
          <p>{error}</p>
          <p className="td-note">
            {COPY.failFallback}{' '}
            <a href={fallback}>{COPY.failMail} {NUMU_NAP.email}</a>
          </p>
        </div>
      )}
    </form>
          {shareLink && packLink && <p ref={keepRef} className="td-note td-keep" style={{ scrollMarginTop: '12rem' }}>{COPY.keep}</p>}
          {shareLink && (
            <ShareLink getLink={shareLink}>
              {packLink}
              {cardReady
                ? <a className="td-ghost" href={cardReady} download={fill(COPY.cardFile, { code: card.code })}>{COPY.saveCard}</a>
                : <button type="button" className="td-ghost" disabled>{COPY.saveCard}</button>}
            </ShareLink>
          )}
    </>
  )
}
