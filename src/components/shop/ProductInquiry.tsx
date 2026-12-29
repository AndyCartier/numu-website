'use client'

import { useEffect, useId, useRef, useState } from 'react'
import type { ProductInquiry as InquiryConfig, ProductVariant } from '@/lib/commerce/catalogue'
import { trackLead } from '@/lib/analytics'
import { NUMU_NAP } from '@/lib/siteFacts'

type Props = {
  general?: boolean
  productId: string
  productName: string
  slug: string
  variants?: ProductVariant[]
  inquiry?: InquiryConfig
  booking?: 'session' | 'interest'
}

const PROJECT_TYPES = ['Hospitality', 'Residential', 'Workplace', 'Retail', 'Cultural / gallery', 'Event', 'Private collection', 'Other']

const field = 'numu-inquiry-field block w-full bg-transparent border-b mt-2 py-3 font-sans'
const labelStyle = { fontSize: '.875rem' } as const
const DRAFT_FIELDS = ['name', 'email', 'productName', 'variant', 'quantityOrArea', 'projectLocation', 'country', 'projectType', 'message']
const DRAFT_TTL = 30 * 60 * 1000

// Product-specific inquiry. Posts to the existing Resend-backed /api/shop/inquiry route; if that is
// unavailable the visitor is offered a prefilled email instead. Success is shown only on a 2xx.
export default function ProductInquiry({ productId, productName, slug, variants, inquiry, booking, general = false }: Props) {
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [error, setError] = useState('')
  const [fallback, setFallback] = useState('')
  const id = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const draftKey = `numu-enquiry:v1:${general ? 'project' : productId || slug}`

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(draftKey)
      if (!raw) return
      const saved = JSON.parse(raw)
      if (!Number.isFinite(saved.updatedAt) || saved.updatedAt > Date.now() || Date.now() - saved.updatedAt > DRAFT_TTL || !saved.values || typeof saved.values !== 'object') { sessionStorage.removeItem(draftKey); return }
      for (const name of DRAFT_FIELDS) {
        const input = formRef.current?.elements.namedItem(name)
        const value = saved.values[name]
        if ((input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement || input instanceof HTMLSelectElement) && typeof value === 'string' && value.length <= 2000) input.value = value
      }
    } catch { /* Storage is optional; the form remains usable without it. */ }
  }, [draftKey])

  function saveDraft() {
    if (!formRef.current) return
    const data = new FormData(formRef.current)
    const values = Object.fromEntries(DRAFT_FIELDS.filter(name => data.has(name)).map(name => [name, String(data.get(name)).slice(0, 2000)]))
    try { sessionStorage.setItem(draftKey, JSON.stringify({ updatedAt: Date.now(), values })) } catch { /* Private browsing may disable storage. */ }
  }

  function clearDraft() {
    try { sessionStorage.removeItem(draftKey) } catch {}
    formRef.current?.reset()
    setStatus('idle'); setError(''); setFallback('')
  }
  const realVariants = variants?.filter(v => v.available !== false) ?? []

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (status === 'sending') return
    const form = new FormData(event.currentTarget)
    const payload = Object.fromEntries(form.entries()) as Record<string, string>
    const productUrl = window.location.origin + window.location.pathname
    const summary = [
      `Interest: ${general ? payload.productName : productName}`,
      `Reply to: ${payload.email || ''}`,
      payload.variant ? `Option: ${payload.variant}` : '',
      payload.quantityOrArea ? `${inquiry?.quantityLabel || 'Quantity'}: ${payload.quantityOrArea}` : '',
      payload.projectType ? `Project type: ${payload.projectType}` : '',
      payload.projectLocation ? `Project location: ${payload.projectLocation}` : '',
      `Page: ${productUrl}`,
    ].filter(Boolean).concat(['', payload.message || '']).join('\n')
    setFallback(`mailto:${NUMU_NAP.email}?subject=${encodeURIComponent(`Inquiry: ${productName}`)}&body=${encodeURIComponent(`${summary}\n\n${payload.name || ''}`)}`)
    setStatus('sending'); setError('')
    try {
      const response = await fetch('/api/shop/inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, kind: general ? 'project' : 'product', productId, productName: general ? payload.productName : productName, slug, sourcePage: productUrl }),
      })
      if (response.ok) { try { sessionStorage.removeItem(draftKey) } catch {} setStatus('sent'); trackLead(general ? 'project' : booking ?? 'product', general ? 'project-form' : productId || slug); return }
      const result = await response.json().catch(() => ({}))
      setError(response.status === 400 && typeof result.error === 'string' ? result.error : 'Your message could not be sent from the website just now.')
      setStatus('error')
    } catch {
      setError('Your message could not be sent from the website just now.')
      setStatus('error')
    }
  }

  if (status === 'sent') {
    return (
      <div role="status" className="py-6">
        <p className="font-display" style={{ fontSize: 'clamp(1.8rem,3vw,2.4rem)', lineHeight: 1.1 }}>{general ? 'Thank you. Your project enquiry has reached NUMU.' : `Thank you. Your inquiry about ${productName} has reached NUMU.`}</p>
        <p className="font-sans mt-4 leading-[1.7]" style={{ fontSize: '.9rem', opacity: .66 }}>The team in Dubai will reply to the email address you provided.</p>
      </div>
    )
  }

  return (
    <form ref={formRef} onChange={saveDraft} onSubmit={submit} aria-busy={status === 'sending'} className="numu-project-form grid gap-6" aria-describedby={`${id}-note`}>
      {!general && <p className="font-sans uppercase tracking-[.14em]" style={{ fontSize: '.625rem', opacity: .6 }}>{booking === 'session' ? 'Booking request for' : booking === 'interest' ? 'Registering interest in' : 'Inquiry for'} <strong style={{ fontWeight: 600 }}>{productName}</strong></p>}
      <div className="grid sm:grid-cols-2 gap-6">
        <label className="font-sans" style={labelStyle}>Name<input required name="name" autoComplete="name" maxLength={120} className={field} /></label>
        <label className="font-sans" style={labelStyle}>Email<input required type="email" name="email" autoComplete="email" maxLength={254} className={field} /></label>
      </div>
      {general && <label className="font-sans" style={labelStyle}>What are you interested in?
        <select name="productName" className={field} defaultValue="Not sure yet">
          {['FOLD surfaces', 'Material samples', 'Lighting', 'Objects and furniture', 'Bespoke commission', 'Not sure yet'].map(interest => <option key={interest}>{interest}</option>)}
        </select>
      </label>}
      {realVariants.length > 1 && (
        <label className="font-sans" style={labelStyle}>Option
          <select name="variant" className={`${field} p-0`} defaultValue={realVariants.find(v => v.id === 'undecided')?.name ?? realVariants[0].name}>
            {realVariants.map(v => <option key={v.id} value={v.name}>{v.name}</option>)}
          </select>
        </label>
      )}
      <div className="grid sm:grid-cols-2 gap-6">
        <label className="font-sans" style={labelStyle}>{inquiry?.quantityLabel || 'Quantity'} <span style={{ color: '#62584d' }}>(optional)</span><input name="quantityOrArea" maxLength={120} className={field} /></label>
        {inquiry?.projectFields
          ? <label className="font-sans" style={labelStyle}>Project location <span style={{ color: '#62584d' }}>(optional)</span><input name="projectLocation" autoComplete="address-level2" maxLength={120} className={field} /></label>
          : <label className="font-sans" style={labelStyle}>Country <span style={{ color: '#62584d' }}>(optional)</span><input name="country" autoComplete="country-name" maxLength={120} className={field} /></label>}
      </div>
      {inquiry?.projectFields && !general && (
        <label className="font-sans" style={labelStyle}>Project type <span style={{ color: '#62584d' }}>(optional)</span>
          <select name="projectType" className={`${field} p-0`} defaultValue="">
            <option value="">Select</option>
            {PROJECT_TYPES.map(type => <option key={type}>{type}</option>)}
          </select>
        </label>
      )}
      <label className="font-sans" style={labelStyle}>{general ? 'Tell us about your project' : 'Message'}<textarea required name="message" rows={4} maxLength={2000} className={field} placeholder={general ? 'What are you making? Where will it go? Include an approximate size or timeline if you know it.' : 'Space, timing, size, finish or any questions'} /></label>
      <input tabIndex={-1} autoComplete="off" name="website" className="hidden" aria-hidden="true" />
      <div>
        <button className="shop-cta" disabled={status === 'sending'}>{status === 'sending' ? 'Sending…' : `${inquiry?.cta || 'Send inquiry'} →`}</button>
        <p id={`${id}-note`} className="font-sans mt-4 leading-[1.6]" style={{ fontSize: '.875rem', color: '#62584d' }}>
          {general ? 'Your brief goes directly to the NUMU team in Dubai. We use your details to respond to this enquiry.' : booking === 'session' ? 'Your request goes directly to the NUMU team. We reply with a booking link and the session fee.' : booking === 'interest' ? 'We will only use your email to tell you about upcoming sessions.' : 'Price on request. Your inquiry goes directly to the NUMU team with this product and page attached.'}
        </p>
        <p className="font-sans mt-3" style={{ fontSize: '.8125rem', color: '#62584d' }}>Read our <a href="/privacy" className="underline underline-offset-4">privacy policy</a>. Your draft is kept in this tab for up to 30 minutes. <button type="button" disabled={status === 'sending'} onClick={clearDraft} className="underline underline-offset-4">Clear draft</button></p>
      </div>
      {status === 'error' && (
        <div role="alert" className="p-5" style={{ border: '1px solid rgba(128,128,128,.3)' }}>
          <p className="font-sans" style={{ fontSize: '.85rem' }}>{error}</p>
          <p className="font-sans mt-2 leading-[1.6]" style={{ fontSize: '.8rem', opacity: .72 }}>
            We could not confirm delivery. You can email us directly; your details are already filled in:{' '}
            <a href={fallback} style={{ color: 'inherit', textDecoration: 'underline', textUnderlineOffset: 3 }}>email {NUMU_NAP.email}</a>
          </p>
        </div>
      )}
    </form>
  )
}
