'use client'

import Link from 'next/link'
import { useId, useState } from 'react'
import { trackLead } from '@/lib/analytics'
import { TEXTURE_KIT_PATH } from '@/lib/textureKit'

/** One field, instant download. The email copy is a convenience, never a gate. */
export default function TextureKit({ source, heading: Heading = 'h2' }: { source: string; heading?: 'h1' | 'h2' }) {
  const [email, setEmail] = useState('')
  const [website, setWebsite] = useState('')
  const [status, setStatus] = useState<'idle' | 'loading' | 'sent' | 'error'>('idle')
  const [emailed, setEmailed] = useState(false)
  const [error, setError] = useState('')
  const id = useId()

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (status === 'loading') return
    setStatus('loading')
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, website, requestType: 'texture_kit', source }),
      })
      if (!res.ok) {
        setError(res.status === 400 ? 'Please check your email address.'
          : res.status === 429 ? 'Too many attempts from this connection. Please wait a few minutes.'
            : 'That did not go through. Please try again, or write to andy@numu.bio.')
        setStatus('error')
        return
      }
      const data = await res.json().catch(() => ({}))
      setEmailed(data.emailSent === true)
      setStatus('sent')
      trackLead('texture_kit', source)
    } catch {
      setError('That did not go through. Please try again, or write to andy@numu.bio.')
      setStatus('error')
    }
  }

  return (
    <section id="texture-kit" className="numu-kit" aria-labelledby={`${id}-title`}>
      <div className="numu-kit-swatch" role="img" aria-label="Seamless PALMYCO surface texture" />
      <div className="numu-kit-body">
        <Heading id={`${id}-title`} className="font-display">Put PALMYCO™ in your next render.</Heading>
        <p>A seamless 2K texture made from a photograph of the real grown surface, with height and normal maps. Free to use in your project visuals.</p>
        {status === 'sent' ? (
          <div role="status" className="numu-kit-done">
            <a href={TEXTURE_KIT_PATH} download className="numu-button">Download the kit <span aria-hidden>↓</span></a>
            <p>{emailed ? 'We also sent the link to your inbox.' : 'Save it now: the email copy did not go out.'} Working on a real project? <Link href="/#contact">Tell us about it</Link>.</p>
          </div>
        ) : (
          <form onSubmit={submit} aria-busy={status === 'loading'}>
            <input type="text" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={e => setWebsite(e.target.value)} className="hidden" aria-hidden="true" />
            <div className="numu-kit-row">
              <input type="email" name="email" required maxLength={254} autoComplete="email" inputMode="email" aria-label="Email address" placeholder="you@studio.com" value={email} onChange={e => setEmail(e.target.value)} />
              <button type="submit" disabled={status === 'loading'} className="numu-button">{status === 'loading' ? 'Sending…' : 'Get the texture'}</button>
            </div>
            {status === 'error' && <p role="alert" className="numu-kit-error">{error}</p>}
            <p className="numu-kit-note">One email with the link, and at most one personal note from Andy. No newsletter. <Link href="/privacy">Privacy</Link></p>
          </form>
        )}
      </div>
    </section>
  )
}
