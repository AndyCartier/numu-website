import { fitWall } from './layout'
import { publishLine } from './designTerms'
import { emailDomain } from '../leads'
import type { FinishId, FinishMix, TileDesign } from './types'
import { COPY, fill, specimenWords } from './copy'
import { encodeDesign, studyCode } from './share'
import { ROOM_PARAM, viewQuery, type LinkView } from './linkView'

/**
 * The design pack: what "Email me my design" sends (packEmail.ts) and what the printable sheet shows. The sheet and
 * NUMU's note read their facts from packFacts. Only what the configurator knows is stated: names, sizes,
 * tones and counts. No specs, performance or process words.
 */

const L = COPY.lead
const S = COPY.sheet
const FINISHES: FinishId[] = ['ivory', 'rust', 'dark']

/** The roles offered in the light form. The API accepts these or nothing. */
export const LEAD_ROLES: readonly string[] = L.roles

/** The wall the counts describe. Width and height are the wall's clear area, in mm, when known. */
export type PackWall = { cols: number; rows: number; counts: FinishMix; wallWidthMm?: number; wallHeightMm?: number }

const nearestJoint = (mm: number) => COPY.size.joints.reduce((best, j) => (Math.abs(j.mm - mm) < Math.abs(best.mm - mm) ? j : best), COPY.size.joints[1])
const metres = (mm: number) => (Math.round(mm / 100) / 10).toFixed(1)

/** "White 30, Orange 18, Brown 6", tones with none left out. */
export function toneCounts(counts: FinishMix): string {
  return FINISHES.filter(f => counts[f] > 0).map(f => `${COPY.finish.names[f]} ${counts[f]}`).join(', ')
}

/** The rows of the sheet and the email, in order. The wall row is left out when no wall is given. */
export function packFacts(d: TileDesign, wall?: PackWall | null): [string, string][] {
  const words = specimenWords(d)
  const { size } = d
  const joint = nearestJoint(d.wall.jointMm)
  const tones = words.values.split(COPY.label.sep)[0]
  const mode = COPY.finish.modes[d.wall.arrangement]
  const rows: [string, string][] = [
    [S.shape, words.name],
    [S.outline, COPY.size.outlines[size.outline]],
    [S.size, size.outline === 'hexagon' ? fill(S.sizeHex, { w: size.widthMm }) : fill(COPY.label.size, { w: size.widthMm, h: size.heightMm })],
    [S.joints, fill(S.joint, { label: joint.label, mm: d.wall.jointMm })],
    [S.finish, tones],
    [S.pattern, d.wall.arrangement === 'drift' ? fill(S.drift, { mode, dir: COPY.finish.drift[d.wall.driftDirection].toLowerCase() }) : mode],
  ]
  const hand = Object.keys(d.wall.overrides).length
  if (hand) rows.push([S.hand, String(hand)])
  if (wall && wall.cols > 0 && wall.rows > 0) {
    const n = wall.counts.ivory + wall.counts.rust + wall.counts.dark
    const count = wall.wallWidthMm && wall.wallHeightMm
      ? fill(S.wallCount, { n, cols: wall.cols, rows: wall.rows, w: metres(wall.wallWidthMm), h: metres(wall.wallHeightMm) })
      : fill(S.wallCountShort, { n, cols: wall.cols, rows: wall.rows })
    const toneLine = toneCounts(wall.counts)
    rows.push([S.wall, toneLine ? `${count}. ${toneLine}` : count])
  }
  return rows
}

/** The printable sheet for a design. room and light pick the room render; both are checked again on the sheet.
 *  The wall and the fit are only carried along, for the sheet's own link back to the design. */
export function sheetLink(d: TileDesign, origin: string, room?: { room?: string | null; light?: string | null } & Pick<LinkView, 'wallMm' | 'fit'>): string {
  const q = new URLSearchParams({ d: encodeDesign(d) })
  if (room?.room && ROOM_PARAM.test(room.room)) q.set('r', room.room)
  if (room?.light && ROOM_PARAM.test(room.light)) q.set('l', room.light)
  return `${origin.replace(/\/+$/, '')}/design-your-tile/sheet?${q.toString()}${viewQuery({ wallMm: room?.wallMm, fit: room?.fit })}`
}

/**
 * The first word of a name, only if it reads as a name (letters only). Anything else (a link, a
 * domain, an address, symbols) is never echoed into an email that goes to the address typed in the form.
 */
export function greetingName(name: string): string {
  if (/[@/:.\\]|www/i.test(name)) return ''
  const first = name.trim().split(/\s+/)[0] ?? ''
  return /^\p{L}{1,40}$/u.test(first) ? first : ''
}

/** Server-validated lead. Built by the API route, never taken straight from the browser. */
export type CleanLead = {
  email: string
  name: string
  role: string
  design: TileDesign
  designLink: string
  /** Null when the sheet is turned off. */
  sheetLink: string | null
  wall: PackWall | null
}

/** What the form tells the visitor (COPY.lead.consent), stored with the lead as the contact route does. */
export const PACK_PERMISSION = 'one email with the design and replies to it, no newsletter'

/** NUMU's facts for a pack: the wall the visitor entered, fitted on its own, then the wall in the room picture. */
export function packTeamFacts({ design, wall }: Pick<CleanLead, 'design' | 'wall'>): [string, string][] {
  if (!wall?.wallWidthMm || !wall.wallHeightMm) return packFacts(design, wall)
  const fit = fitWall(design.size, wall.wallWidthMm, wall.wallHeightMm, design.wall.jointMm)
  return [
    ['Wall entered', `${Number((wall.wallWidthMm / 1000).toFixed(2))} × ${Number((wall.wallHeightMm / 1000).toFixed(2))} m${fit.none ? '' : `, ${fit.tileCount} whole tiles`}`],
    ...packFacts(design, { cols: wall.cols, rows: wall.rows, counts: wall.counts }),
  ]
}

/** The lead row's notes, the way the brief route writes its own. */
export function leadNotes(lead: CleanLead, submittedAt = new Date()): string {
  return [
    publishLine(false),
    `Website request: tile_pack. Page source tag: tile-designer. Submitted ${submittedAt.toISOString()}. Permission: ${PACK_PERMISSION}.`,
    'Tile design pack (email only, no brief)',
    ...([['Name', lead.name], ['Company', emailDomain(lead.email)], ['Role', lead.role]] as const).filter(([, v]) => v).map(([k, v]) => `${k}: ${v.replace(/\s*\n\s*/g, ' ')}`),
    `Design: ${specimenWords(lead.design).name}, study ${studyCode(lead.design)}`,
    ...packTeamFacts(lead).map(([k, v]) => `${k}: ${v}`),
  ].join('\n').slice(0, 8000) + `\nDesign link: ${lead.designLink}${lead.sheetLink ? `\nSheet: ${lead.sheetLink}` : ''}`
}
