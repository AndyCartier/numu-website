'use client'

import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { SubpageNav } from '@/components/SubpageNav'
import { useCart } from '@/components/shop/CartProvider'
import { trackLead } from '@/lib/analytics'
import { getProduct } from '@/lib/commerce/catalogue'

function InquiryForm() {
  const params = useSearchParams()
  const product = getProduct(params.get('product') || '')
  const { lines } = useCart()
  const cartRequest = params.get('cart') === '1'
  const project = params.get('type') === 'project'
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (status === 'sending') return
    setStatus('sending')
    const payload = Object.fromEntries(new FormData(event.currentTarget).entries())
    try {
    const result = await fetch('/api/shop/inquiry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, cartLines: cartRequest ? lines : undefined, kind: project ? 'project' : 'international', productId: product?.id, productName: product?.name, slug: product?.slug, sourcePage: window.location.href }) })
    setStatus(result.ok ? 'sent' : 'error')
    if (result.ok) trackLead(project ? 'project' : 'international', product?.slug ?? 'order-form')
    } catch {
      setStatus('error')
    }
  }
  return <section className="px-6 md:px-12 py-16 md:py-24"><div className="max-w-[760px] mx-auto"><p className="numu-muted numu-small font-sans uppercase tracking-[.18em]">NUMU / Products</p><h1 className="numu-title font-display mt-5">{project ? 'Start a project.' : 'Order outside the GCC.'}</h1><p className="numu-muted font-sans mt-7 leading-[1.8]">{product ? `${product.name} is held with this request.` : 'Tell us what you are considering and we will return with the appropriate order or shipping route.'}</p>{status === 'sent' ? <p role="status" className="font-display mt-12" style={{ fontSize: '2rem' }}>Thank you. We will be in touch.</p> : <form onSubmit={submit} aria-busy={status === 'sending'} className="mt-12 grid gap-6">{[['name','Name'],['email','Email'],['company','Company / studio'],['country','Country']].map(([name,label]) => <label key={name} className="font-sans numu-small">{label}<input required={name === 'name' || name === 'email' || name === 'country'} type={name === 'email' ? 'email' : 'text'} name={name} className="numu-field" /></label>)}{project && <><label className="font-sans numu-small">Project location<input name="projectLocation" className="numu-field" /></label><label className="font-sans numu-small">Approximate quantity or area<input name="quantityOrArea" className="numu-field" /></label><label className="font-sans numu-small">Target date<input name="targetDate" className="numu-field" /></label></>}<label className="font-sans numu-small">Message <span className="numu-muted">(optional)</span><textarea name="message" rows={4} className="numu-field" /></label><input tabIndex={-1} autoComplete="off" name="website" className="hidden" /><button className="shop-cta justify-self-start" disabled={status === 'sending'}>{status === 'sending' ? 'Sending' : project ? 'Send project inquiry' : 'Send order request'}</button>{status === 'error' && <p role="alert" className="numu-body font-sans">Sending is temporarily unavailable. Please try again shortly.</p>}</form>}</div></section>
}

export default function InquiryPage() {
  return <main className="min-h-screen" style={{ background: '#f5f1e8', color: '#1a1714' }}><SubpageNav currentPath="/shop" /><Suspense fallback={<div className="min-h-[50vh]" />}><InquiryForm /></Suspense></main>
}
