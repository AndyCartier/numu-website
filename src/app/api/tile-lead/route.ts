import { randomUUID } from 'crypto'
import { NextResponse } from 'next/server'
import { Resend } from 'resend'
import { DEFAULT_SITE_URL, getAllowedOriginHosts, isLocalDevelopmentHost } from '@/lib/site'
import { FOUNDER_FROM, NOTIFY_FROM, logEmailError, notificationHeaders } from '@/lib/email'
import { recordLead } from '@/lib/leads'
import { enforceRateLimit, readJsonObject, requestErrorResponse } from '@/lib/requestSecurity'
import { designLink, sanitizeDesign } from '@/lib/tile-designer/share'
import { CID_TILE } from '@/lib/tile-designer/briefEmail'
import { buildPackEmail, buildPackTeamEmail } from '@/lib/tile-designer/packEmail'
import { knownView } from '@/lib/tile-designer/knownView'
import { WALL_LIMIT_MM } from '@/lib/tile-designer/linkView'
import { drawTile } from '@/lib/tile-designer/tilePicture'
import { LEAD_FLAGS } from '@/lib/tile-designer/leadFlags'
import roomIndex from '../../../../public/tile-designer/rooms/index.json' with { type: 'json' }
import { LEAD_ROLES, leadNotes, sheetLink, type CleanLead, type PackWall } from '@/lib/tile-designer/leadPack'

/**
 * "Email me my design": the light capture. Email only (name and role optional). Saves a lead row the way the brief
 * does, then sends the visitor their design pack (tile drawing, facts, links). Patterns follow /api/tile-brief:
 * origin check, shared rate limit, byte-counted JSON, honeypot, server-side validation, record first, email second.
 * No picture is accepted from the browser at all: the only image in the pack is the tile drawn here on the server from
 * the validated design, so this route cannot be used to send someone else an arbitrary picture under the NUMU name.
 * The address is still not verified, so the rate limit and the fixed wording are what keep it from being misused.
 */
export const runtime = 'nodejs'

const MAX_BODY_BYTES = 64 * 1024
const MAX_GRID = 80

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
// Strip control characters, trim, length-limit.
function text(input: unknown, limit: number) {
  if (typeof input !== 'string') return ''
  return input.replace(/[\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, limit)
}
const oneOf = (input: unknown, list: readonly string[]) => (typeof input === 'string' && list.includes(input) ? input : '')
const count = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : 0)

// Only the counts travel: the pack states how many tiles of each tone the wall shown holds, nothing per tile.
function cleanWall(raw: unknown): PackWall | null {
  if (!isRecord(raw) || !isRecord(raw.counts)) return null
  const cols = count(raw.cols, MAX_GRID), rows = count(raw.rows, MAX_GRID)
  if (!cols || !rows) return null
  const cap = cols * rows
  const counts = { ivory: count(raw.counts.ivory, cap), rust: count(raw.counts.rust, cap), dark: count(raw.counts.dark, cap) }
  if (counts.ivory + counts.rust + counts.dark > cap) return null
  const w = count(raw.wallWidthMm, WALL_LIMIT_MM[0] + 1), h = count(raw.wallHeightMm, WALL_LIMIT_MM[1] + 1)
  return { cols, rows, counts, ...(w >= 1 && h >= 1 && w <= WALL_LIMIT_MM[0] && h <= WALL_LIMIT_MM[1] ? { wallWidthMm: w, wallHeightMm: h } : {}) }
}

export async function POST(req: Request) {
  if (!LEAD_FLAGS.emailMyDesign) return json({ error: 'Not found' }, 404)
  if (!allowedOrigin(req)) return json({ error: 'Forbidden' }, 403)
  let body: Record<string, unknown>
  try {
    const limited = await enforceRateLimit(req, 'tile-lead', 5, 600)
    if (limited) return limited
    body = await readJsonObject(req, MAX_BODY_BYTES)
  } catch (error) { return requestErrorResponse(error) }

  if (typeof body.website === 'string' && body.website.trim()) return json({ ok: true, sent: true }) // honeypot

  const email = text(body.email, 254).toLowerCase()
  if (!/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(email)) return json({ error: 'Please check your email address.' }, 400)

  // Never trust the design from the browser: validate it, then rebuild the links from it.
  const design = sanitizeDesign(body.design)
  if (!design) return json({ error: 'The design could not be read. Please reload the page and try again.' }, 400)

  const origin = DEFAULT_SITE_URL
  const wall = cleanWall(body.wall)
  // The link opens on the wall the email states.
  const view = knownView({ ...(isRecord(body.view) ? body.view : {}), wallMm: [wall?.wallWidthMm, wall?.wallHeightMm] })
  const room = roomIndex.rooms.find(r => r.id === body.room)
  const light = room?.variants.find(v => v.id === body.light)
  const lead: CleanLead = {
    email,
    name: text(body.name, 120),
    role: oneOf(body.role, LEAD_ROLES),
    design,
    designLink: designLink(design, origin, view),
    sheetLink: LEAD_FLAGS.designSheet ? sheetLink(design, origin, { room: room?.id, light: light?.id, wallMm: view.wallMm, fit: view.fit }) : null,
    wall,
  }

  // Save the lead in the NUMU pipeline first, the way the brief does. Best effort, never blocks the email.
  const recorded = await recordLead({ email, source: 'website-tile-pack', notes: leadNotes(lead) })
  // sent tells the page whether the pack was accepted for delivery, so it promises only that.
  if (!process.env.RESEND_API_KEY) return recorded ? json({ ok: true, sent: false }) : json({ error: 'Email service unavailable' }, 503)

  const resend = new Resend(process.env.RESEND_API_KEY)
  const id = randomUUID()
  let sent = false
  try {
    // Drawn here from the design. Any picture sent by the browser is ignored.
    const tile = drawTile(design)
    const pack = buildPackEmail(lead, !!tile)
    const result = await resend.emails.send({
      from: FOUNDER_FROM,
      to: [email],
      replyTo: process.env.CONTACT_TO_EMAIL || 'andy@numu.bio',
      subject: pack.subject,
      html: pack.html,
      text: pack.text,
      ...(tile ? { attachments: [{ filename: 'tile.png', content: tile, contentType: 'image/png', contentId: CID_TILE }] } : {}),
      headers: notificationHeaders(id, 'tile_pack'),
      tags: [{ name: 'request_type', value: 'tile_pack' }],
    })
    if (result.error) logEmailError('tile pack', result.error)
    else sent = true
  } catch (error) { logEmailError('tile pack', error) }

  if (!sent && !recorded) return json({ error: 'Failed to send' }, 502)

  // The team's note is a courtesy copy: its failure never changes what the visitor is told.
  if (LEAD_FLAGS.teamCopy) {
    try {
      const note = buildPackTeamEmail(lead)
      const result = await resend.emails.send({
        from: NOTIFY_FROM,
        to: [process.env.ORDER_NOTIFICATION_EMAIL || process.env.CONTACT_TO_EMAIL || 'andy@numu.bio'],
        replyTo: email,
        subject: note.subject,
        html: note.html,
        text: note.text,
        headers: notificationHeaders(`${id}-team`, 'tile_pack_team'),
        tags: [{ name: 'request_type', value: 'tile_pack_team' }],
      })
      if (result.error) logEmailError('tile pack team note', result.error)
    } catch (error) { logEmailError('tile pack team note', error) }
  }

  return json({ ok: true, sent })
}
