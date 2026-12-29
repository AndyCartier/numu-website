import { recordLead } from '@/lib/leads'
import { readJsonObject, enforceRateLimit, requestErrorResponse } from '@/lib/requestSecurity'
import { normalizeCart } from '@/lib/commerce/cart'
import { getProduct } from '@/lib/commerce/catalogue'
import { randomUUID } from 'crypto'
import { NextResponse } from 'next/server'
import { Resend } from 'resend'
import { buildAbsoluteUrl, getAllowedOriginHosts, isLocalDevelopmentHost } from '@/lib/site'
import { NOTIFY_FROM, logEmailError, notificationHeaders, notificationHtml } from '@/lib/email'

const KINDS = ['international', 'project', 'product'] as const
type Kind = typeof KINDS[number]
const SUBJECT: Record<Kind, string> = { international: 'International order inquiry', project: 'Project inquiry', product: 'Product inquiry' }

function allowed(req: Request) {
  const origin = req.headers.get('origin')
  if (!origin) return process.env.NODE_ENV !== 'production'
  try {
    const source = new URL(origin).host
    const request = new URL(req.url).host
    return source === request || (isLocalDevelopmentHost(source) && isLocalDevelopmentHost(request)) || getAllowedOriginHosts().has(source)
  } catch { return false }
}

const value = (input: unknown, limit = 500) => typeof input === 'string' ? input.trim().slice(0, limit) : ''
const json = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } })

async function handlePost(req: Request) {
  if (!allowed(req)) return json({ error: 'Forbidden' }, 403)
  const quota = await enforceRateLimit(req, 'inquiry', 5, 600, 'memory')
  if (quota) return quota
  const body = await readJsonObject(req)
  if (!body || body.website || !KINDS.some(kind => kind === body.kind)) return json({ error: 'Invalid request' }, 400)
  const fieldLimits: Record<string, number> = { name: 120, email: 254, country: 120, message: 2000, variant: 120, company: 500, projectType: 60, projectLocation: 500, quantityOrArea: 500, targetDate: 500, productId: 500, productName: 500, slug: 500, sourcePage: 1000 }
  for (const [field, max] of Object.entries(fieldLimits)) {
    if (body[field] !== undefined && (typeof body[field] !== 'string' || body[field].length > max)) return json({ error: 'Invalid request' }, 400)
  }
  const kind = body.kind as Kind
  const name = value(body.name, 120), email = value(body.email, 254), country = value(body.country, 120), message = value(body.message, 2000)
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Please provide your name and a valid email address.' }, 400)
  if (kind === 'international' && !country) return json({ error: 'Please provide a name, email, and country.' }, 400)
  if ((kind === 'product' || kind === 'project') && !message) return json({ error: 'Please add a short message so we can answer properly.' }, 400)

  // Product identity is resolved from the catalogue, not trusted from the browser.
  const product = getProduct(value(body.slug) || value(body.productId))
  const productName = product?.name || value(body.productName)
  const productUrl = product ? buildAbsoluteUrl(`/shop/${product.slug}`).toString() : ''
  const rows = [
    ['Product', productName], ['Product page', productUrl], ['Option', value(body.variant, 120)],
    ['Name', name], ['Email', email], ['Country', country], ['Company', value(body.company)],
    ['Project type', value(body.projectType, 60)], ['Project location', value(body.projectLocation)],
    ['Quantity / area', value(body.quantityOrArea)], ['Target date', value(body.targetDate)], ['Message', message],
    ['Product ID', product?.id || value(body.productId)],
    ['Cart selection', normalizeCart(body.cartLines).map(line => `${getProduct(line.productId)?.name} / ${line.variantId || 'standard'} × ${line.quantity}`).join('; ')],
    ['Submitted from', value(body.sourcePage, 1000)], ['Time', new Date().toUTCString()],
  ].filter(([, v]) => v) as [string, string][]
  const fields = rows.map(([k, v]) => `${k}: ${v}`).join('\n')
  const recorded = kind === 'project' && await recordLead({ email, source: 'website-project', notes: fields })
  if (!process.env.RESEND_API_KEY) return recorded ? json({ ok: true }) : json({ error: 'Email service unavailable' }, 503)
  const subjectKind = product?.category === 'Experiences' ? (product.status === 'coming_soon' ? 'Interest registration' : 'Session booking request') : SUBJECT[kind]

  try {
    const result = await new Resend(process.env.RESEND_API_KEY).emails.send({
      from: NOTIFY_FROM,
      to: [process.env.ORDER_NOTIFICATION_EMAIL || process.env.CONTACT_TO_EMAIL || 'andy@numu.bio'],
      replyTo: email,
      subject: `${subjectKind} — ${productName || name}`,
      text: fields,
      html: notificationHtml(`${subjectKind}${productName ? ` — ${productName}` : ''}`, rows.filter(([k]) => k !== 'Message'), message || undefined),
      headers: notificationHeaders(randomUUID(), `shop_${kind}`),
      tags: [{ name: 'request_type', value: `shop_${kind}` }],
    })
    if (result.error) { logEmailError('shop inquiry', result.error); return json({ error: 'Failed to send' }, 502) }
    return json({ ok: true })
  } catch (error) { logEmailError('shop inquiry', error); return json({ error: 'Failed to send' }, 500) }
}

export async function POST(req: Request) {
  try { return await handlePost(req) } catch (error) { return requestErrorResponse(error) }
}
