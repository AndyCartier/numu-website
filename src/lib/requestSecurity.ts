import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'

export class RequestError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

// Count actual bytes, including chunked requests; Content-Length is only an early check.
export async function readJsonObject(req: Request, maxBytes = 8192): Promise<Record<string, unknown>> {
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new RequestError(415, 'Expected JSON')
  const length = req.headers.get('content-length')
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes)) throw new RequestError(413, 'Request too large')
  const reader = req.body?.getReader()
  if (!reader) throw new RequestError(400, 'Invalid request')
  let size = 0
  const chunks: Uint8Array[] = []
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBytes) { await reader.cancel(); throw new RequestError(413, 'Request too large') }
      chunks.push(value)
    }
    const bytes = Buffer.concat(chunks)
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid object')
    return value as Record<string, unknown>
  } catch (error) {
    if (error instanceof RequestError) throw error
    throw new RequestError(400, 'Invalid request')
  } finally { reader.releaseLock() }
}

export function requestErrorResponse(error: unknown) {
  return NextResponse.json({ error: error instanceof RequestError ? error.message : 'Service temporarily unavailable' }, {
    status: error instanceof RequestError ? error.status : 503,
    headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })
}

const localBuckets = new Map<string, { count: number; expires: number }>()

// Hosted requests use a shared atomic Postgres quota. Local previews use memory only.
// The Vercel edge overwrites this header; self-hosters must supply a trusted identity adapter.
export async function enforceRateLimit(req: Request, scope: string, limit: number, windowSeconds = 600) {
  const local = !process.env.VERCEL && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(req.url).hostname)
  const ip = process.env.VERCEL ? req.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim() || 'unknown' : 'unknown'
  const key = createHash('sha256').update(`${scope}:${ip}`).digest('hex')
  let allowed: boolean, retryAfter: number
  if (local) {
    const now = Date.now()
    for (const [k, b] of localBuckets) if (b.expires <= now) localBuckets.delete(k)
    let bucket = localBuckets.get(key)
    if (!bucket) { bucket = { count: 0, expires: now + windowSeconds * 1000 }; localBuckets.set(key, bucket) }
    bucket.count = Math.min(bucket.count + 1, limit + 1)
    allowed = bucket.count <= limit
    retryAfter = Math.max(1, Math.ceil((bucket.expires - now) / 1000))
  } else {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, secret = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !secret) throw new RequestError(503, 'Service temporarily unavailable')
    const response = await fetch(`${url}/rest/v1/rpc/take_website_rate_limit`, {
      method: 'POST', headers: { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_key: key, p_limit: limit, p_window_seconds: windowSeconds }),
      cache: 'no-store', signal: AbortSignal.timeout(3000),
    })
    if (!response.ok) throw new RequestError(503, 'Service temporarily unavailable')
    const result = await response.json()
    if (typeof result?.allowed !== 'boolean' || !Number.isInteger(result?.retry_after) || result.retry_after < 1) throw new RequestError(503, 'Service temporarily unavailable')
    allowed = result.allowed; retryAfter = result.retry_after
  }
  if (!allowed) return NextResponse.json({ error: 'Too many requests. Please try again shortly.' }, {
    status: 429, headers: { 'Retry-After': String(retryAfter), 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  })
  return null
}
