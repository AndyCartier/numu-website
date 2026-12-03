import { readJsonObject, enforceRateLimit, requestErrorResponse } from '@/lib/requestSecurity'
import { NextRequest, NextResponse } from 'next/server'
import {
  createInvestorAccessToken,
  hasInvestorAccessConfigured,
  investorPrivateHeaders,
  INVESTOR_ACCESS_COOKIE,
  INVESTOR_SESSION_SECONDS,
  isValidInvestorCode,
} from '@/lib/investorAccess'
import { isLocalDevelopmentHost, shouldSecureCookies, SITE_HOST } from '@/lib/site'

export const dynamic = 'force-dynamic'

function allowedOrigin(request: NextRequest) {
  const origin = request.headers.get('origin')
  if (!origin) return false
  try {
    const url = new URL(origin)
    if (isLocalDevelopmentHost(url.host)) {
      return isLocalDevelopmentHost(request.nextUrl.host) && url.origin === request.nextUrl.origin
    }
    return url.protocol === 'https:' &&
      (url.host === request.nextUrl.host || [SITE_HOST, 'numu.bio', 'www.numu.bio'].includes(url.host))
  } catch {
    return false
  }
}

function json(body: Record<string, unknown>, status: number, headers: Record<string, string> = investorPrivateHeaders) {
  return NextResponse.json(body, { status, headers })
}

async function handlePost(request: NextRequest) {
  if (!allowedOrigin(request)) return json({ error: 'Forbidden' }, 403)
  if (!hasInvestorAccessConfigured()) return json({ error: 'Investor access is temporarily unavailable.' }, 503)

  const quota = await enforceRateLimit(request, 'investor-access', 10)
  if (quota) return quota
  const body = await readJsonObject(request, 2048)
  const code = typeof body?.code === 'string' ? body.code : ''
  if (!code || code.length > 256 || !isValidInvestorCode(code)) {
    return json({ error: 'Code not recognised.' }, 401)
  }

  const token = createInvestorAccessToken()
  if (!token) return json({ error: 'Investor access is temporarily unavailable.' }, 503)
  const response = json({ ok: true }, 200)
  response.cookies.set({
    name: INVESTOR_ACCESS_COOKIE,
    value: token,
    httpOnly: true,
    secure: shouldSecureCookies(request),
    sameSite: 'strict',
    path: '/api/investor-content',
    maxAge: INVESTOR_SESSION_SECONDS,
  })
  return response
}

export async function POST(request: NextRequest) {
  try { return await handlePost(request) } catch (error) { return requestErrorResponse(error) }
}
