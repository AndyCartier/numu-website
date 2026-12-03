import { readJsonObject, enforceRateLimit, requestErrorResponse } from '@/lib/requestSecurity'
import { NextResponse } from 'next/server'
import { readGuideToken } from '@/lib/guideLink'
import { growLeadExists } from '@/lib/leads'
import { getAllowedOriginHosts, isLocalDevelopmentHost } from '@/lib/site'

// Opens the /grow guide for an existing subscriber from the emailed link.
// Read-only: never creates a lead and never sends or schedules email.

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } })
}

function isAllowedOrigin(req: Request) {
  const origin = req.headers.get('origin')
  const requestHost = new URL(req.url).host
  if (!origin) return process.env.NODE_ENV !== 'production'
  try {
    const originHost = new URL(origin).host
    if (originHost === requestHost) return true
    if (isLocalDevelopmentHost(originHost) && isLocalDevelopmentHost(requestHost)) return true
    return getAllowedOriginHosts().has(originHost)
  } catch {
    return false
  }
}

async function handlePost(req: Request) {
  if (!isAllowedOrigin(req)) return json({ error: 'Forbidden' }, 403)
  const quota = await enforceRateLimit(req, 'grow-access', 20)
  if (quota) return quota
  const body = await readJsonObject(req, 2048)
  const email = readGuideToken(typeof body?.token === 'string' ? body.token : '')
  if (!email) return json({ error: 'Invalid link' }, 400)
  if (!(await growLeadExists(email))) return json({ error: 'Unknown subscriber' }, 404)
  return json({ ok: true, email })
}

export async function POST(req: Request) {
  try { return await handlePost(req) } catch (error) { return requestErrorResponse(error) }
}
