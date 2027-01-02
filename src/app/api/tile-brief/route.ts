import { randomUUID } from 'crypto'
import { NextResponse } from 'next/server'
import { Resend } from 'resend'
import { DEFAULT_SITE_URL, getAllowedOriginHosts, isLocalDevelopmentHost } from '@/lib/site'
import { FOUNDER_FROM, NOTIFY_FROM, logEmailError, notificationHeaders } from '@/lib/email'
import { recordLead } from '@/lib/leads'
import { enforceRateLimit, readJsonObject, requestErrorResponse } from '@/lib/requestSecurity'
import { BRIEF_OPTIONS, designLink, sanitizeDesign } from '@/lib/tile-designer/share'
import { CID_CARD, CID_ROOM, CID_TILE, briefNotes, buildNumuEmail, buildVisitorEmail, cardFileName, teamFileName, type CleanBrief } from '@/lib/tile-designer/briefEmail'
import { DESIGN_TERMS_VERSION } from '@/lib/tile-designer/designTerms'
import { knownView } from '@/lib/tile-designer/knownView'
import { WALL_LIMIT_MM } from '@/lib/tile-designer/linkView'
import { drawTile } from '@/lib/tile-designer/tilePicture'
import type { FinishId, MouldReport } from '@/lib/tile-designer/types'

export const runtime = 'nodejs'

const MAX_BODY_BYTES = 4 * 1024 * 1024 // under Vercel's 4.5 MB function body limit
const MAX_IMAGE_BYTES = 1_800_000
const MAX_CELLS = 3600
const MAX_GRID = 80
const FINISHES: FinishId[] = ['ivory', 'rust', 'dark']
const JPEG_PREFIX = 'data:image/jpeg;base64,'

function allowedOrigin(req: Request) {
  const origin = req.headers.get('origin')
  if (!origin) return process.env.NODE_ENV !== 'production'
  try {
    const source = new URL(origin).host
    const host = new URL(req.url).host
    return source === host || (isLocalDevelopmentHost(source) && isLocalDevelopmentHost(host)) || getAllowedOriginHosts().has(source)
  } catch { return false }
}

const json = (body: Record<string, unknown>, status = 200, extra: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', ...extra } })

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
// Strip control characters, trim, length-limit. Newlines are kept only where allowed.
function text(input: unknown, limit: number, multiline = false) {
  if (typeof input !== 'string') return ''
  const cleaned = multiline ? input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '') : input.replace(/[\u0000-\u001F\u007F]+/g, ' ')
  return cleaned.trim().slice(0, limit)
}
const oneOf = (input: unknown, list: readonly string[]) => (typeof input === 'string' && list.includes(input) ? input : '')
const finite = (v: unknown, min = -1e6, max = 1e6) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : 0)

function cleanMould(raw: unknown): MouldReport {
  const m = isRecord(raw) ? raw : {}
  const notes = Array.isArray(m.notes) ? m.notes.filter((n): n is string => typeof n === 'string').slice(0, 20).map(n => text(n, 200)) : []
  return {
    ok: m.ok === true,
    maxDepthMm: finite(m.maxDepthMm), minConvexRadiusMm: finite(m.minConvexRadiusMm), minConcaveRadiusMm: finite(m.minConcaveRadiusMm),
    minFeatureMm: finite(m.minFeatureMm), minDraftDeg: finite(m.minDraftDeg), edgeRadiusMm: finite(m.edgeRadiusMm), notes,
  }
}

function cleanFinishMap(raw: unknown) {
  const m = isRecord(raw) ? raw : {}
  const cols = Math.min(MAX_GRID, Math.max(0, Math.round(finite(m.cols, 0, MAX_GRID))))
  const rows = Math.min(MAX_GRID, Math.max(0, Math.round(finite(m.rows, 0, MAX_GRID))))
  const cells: Record<string, FinishId> = {}
  const counts = { ivory: 0, rust: 0, dark: 0 }
  if (isRecord(m.cells)) {
    const keys = Object.keys(m.cells)
    if (keys.length <= MAX_CELLS) {
      for (const key of keys) {
        const match = /^(\d{1,2}),(\d{1,2})$/.exec(key)
        const value = m.cells[key]
        if (!match || Number(match[1]) >= cols || Number(match[2]) >= rows || typeof value !== 'string' || !FINISHES.includes(value as FinishId)) continue
        cells[`${Number(match[1])},${Number(match[2])}`] = value as FinishId
        counts[value as FinishId] += 1
      }
    }
  }
  return { cols, rows, cells, counts }
}

// The wall the visitor typed, [width, height] in mm, within what the Size step accepts.
function cleanWallMm(raw: unknown): [number, number] | null {
  if (!Array.isArray(raw) || raw.length !== 2) return null
  const [w, h] = raw
  return typeof w === 'number' && typeof h === 'number' && w >= 1 && h >= 1 && w <= WALL_LIMIT_MM[0] && h <= WALL_LIMIT_MM[1] ? [w, h] : null
}

// Returns the base64 body if the value is a plausible JPEG data URL under the size limit, else null.
function cleanImage(input: unknown): string | null {
  if (typeof input !== 'string' || !input.startsWith(JPEG_PREFIX)) return null
  const b64 = input.slice(JPEG_PREFIX.length)
  if (!b64 || b64.length > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null
  const bytes = Buffer.from(b64, 'base64')
  if (bytes.length > MAX_IMAGE_BYTES || bytes.length < 100 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null
  return b64
}

export async function POST(req: Request) {
  if (!allowedOrigin(req)) return json({ error: 'Forbidden' }, 403)
  // Shared site helpers: real byte count, JSON only, and the hosted rate limit used by the other forms.
  let body: Record<string, unknown>
  try {
    const limited = await enforceRateLimit(req, 'tile-brief', 5, 600, 'memory')
    if (limited) return limited
    body = await readJsonObject(req, MAX_BODY_BYTES)
  } catch (error) { return requestErrorResponse(error) }

  if (typeof body.website === 'string' && body.website.trim()) return json({ ok: true }) // honeypot

  const name = text(body.name, 120)
  const email = text(body.email, 254).toLowerCase()
  const location = text(body.location, 120)
  if (!name) return json({ error: 'Please tell us your name.' }, 400)
  if (!/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(email)) return json({ error: 'Please check your email address.' }, 400)
  if (!location) return json({ error: 'Please tell us the city or country.' }, 400)

  if (body.termsAccepted !== true || body.designTerms !== DESIGN_TERMS_VERSION) return json({ error: 'Please accept the design terms. If you already did, reload the page and try again.' }, 400)

  // Never trust the design from the browser: validate it, then rebuild the link from it.
  const design = sanitizeDesign(body.design)
  if (!design) return json({ error: 'The design could not be read. Please reload the page and try again.' }, 400)

  const tile = cleanImage(isRecord(body.images) ? body.images.tile : null)
  const room = cleanImage(isRecord(body.images) ? body.images.room : null)
  if (!tile || !room) return json({ error: 'The design images could not be read. Please try again.' }, 400)
  const photo = body.attachPhoto === true ? cleanImage(isRecord(body.images) ? body.images.photo : null) : null

  // The link opens on the wall the email states.
  const link = designLink(design, DEFAULT_SITE_URL, knownView({ ...(isRecord(body.view) ? body.view : {}), wallMm: body.wallMm }))
  const brief: CleanBrief = {
    name, email, location,
    company: text(body.company, 120), phone: text(body.phone, 40),
    projectType: oneOf(body.projectType, BRIEF_OPTIONS.projectType), wallSize: oneOf(body.wallSize, BRIEF_OPTIONS.wallSize),
    timing: oneOf(body.timing, [...BRIEF_OPTIONS.timing, 'Just exploring']),
    message: text(body.message, 2000, true),
    design, designLink: link, mould: cleanMould(body.mould), finishMap: cleanFinishMap(body.finishMap), hasPhoto: !!photo,
    wallMm: cleanWallMm(body.wallMm),
    designTerms: DESIGN_TERMS_VERSION, mayShow: body.mayShow === true,
  }

  // Save the brief in the NUMU pipeline first, the same way the project form does. Best effort, never blocks email.
  const recorded = await recordLead({ email, source: 'website-project', notes: briefNotes(brief), company: brief.company })
  const internal = buildNumuEmail(brief, recorded)
  // copySent tells the page whether the visitor's own copy was accepted for delivery, so it promises only that.
  if (!process.env.RESEND_API_KEY) return recorded ? json({ ok: true, copySent: false }) : json({ error: 'Email service unavailable' }, 503)

  const resend = new Resend(process.env.RESEND_API_KEY)
  const id = randomUUID()
  const inline = [
    // The tile image is the specimen card, named by the design's study code.
    { filename: teamFileName(brief, cardFileName(design)), content: tile, contentType: 'image/jpeg', contentId: CID_CARD },
    { filename: teamFileName(brief, 'room.jpg'), content: room, contentType: 'image/jpeg', contentId: CID_ROOM },
  ]
  try {
    const result = await resend.emails.send({
      from: NOTIFY_FROM,
      to: [process.env.ORDER_NOTIFICATION_EMAIL || process.env.CONTACT_TO_EMAIL || 'andy@numu.bio'],
      replyTo: email,
      subject: internal.subject,
      html: internal.html,
      text: internal.text,
      attachments: [...inline, ...(photo ? [{ filename: teamFileName(brief, 'photo.jpg'), content: photo, contentType: 'image/jpeg' }] : [])],
      headers: notificationHeaders(id, 'tile_brief'),
      tags: [{ name: 'request_type', value: 'tile_brief' }],
    })
    if (result.error) { logEmailError('tile brief', result.error); return recorded ? json({ ok: true, copySent: false }) : json({ error: 'Failed to send' }, 502) }
  } catch (error) { logEmailError('tile brief', error); return recorded ? json({ ok: true, copySent: false }) : json({ error: 'Failed to send' }, 500) }

  // The brief has reached NUMU. A failed confirmation must not turn the visitor's success into an error.
  let copySent = false
  try {
    // Never the browser's images here: this address is typed in by whoever sends the form. The server draws the tile.
    const drawn = drawTile(design)
    const visitor = buildVisitorEmail(brief, !!drawn)
    const result = await resend.emails.send({
      from: FOUNDER_FROM,
      to: [email],
      replyTo: process.env.CONTACT_TO_EMAIL || 'andy@numu.bio',
      subject: visitor.subject,
      html: visitor.html,
      text: visitor.text,
      ...(drawn ? { attachments: [{ filename: 'tile.png', content: drawn, contentType: 'image/png', contentId: CID_TILE }] } : {}),
      headers: notificationHeaders(`${id}-visitor`, 'tile_brief_confirmation'),
      tags: [{ name: 'request_type', value: 'tile_brief_confirmation' }],
    })
    if (result.error) logEmailError('tile brief confirmation', result.error)
    else copySent = true
  } catch (error) { logEmailError('tile brief confirmation', error) }

  return json({ ok: true, copySent })
}
