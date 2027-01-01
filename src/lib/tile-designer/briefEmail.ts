import { emailDomain } from '@/lib/leads'
import { visitorEmail } from '../growEmails'
import type { FinishId, FinishMix, MouldReport, TileBriefPayload, TileDesign } from './types'
import { COPY, fill, specimenWords } from './copy'
import { getFamily } from './families'
import { fitWall } from './layout'
import { greetingName } from './leadPack'
import { publishBox, publishLine, publishMark } from './designTerms'
import { studyCode } from './share'

/** Server-validated brief. Built by the API route, never taken straight from the browser. */
export type CleanBrief = {
  name: string
  email: string
  company: string
  phone: string
  projectType: string
  location: string
  wallSize: string
  timing: string
  message: string
  design: TileDesign
  designLink: string
  mould: MouldReport
  finishMap: TileBriefPayload['finishMap']
  hasPhoto: boolean
  /** The wall the visitor typed in the Size step, in mm. Null when they left it as it was. */
  wallMm: readonly [number, number] | null
  /** The design terms version accepted with this brief. */
  designTerms: string
  /** Whether the visitor also agreed to their design being shown publicly with their name. */
  mayShow: boolean
}

export type BuiltEmail = { subject: string; html: string; text: string }

/** The tile drawn on the server from the checked design (tilePicture.ts). */
export const CID_TILE = 'tile-image'
/** Pictures made in the visitor's browser. They go to NUMU only, never to an address typed in a form. */
export const CID_CARD = 'card-image'
export const CID_ROOM = 'room-image'

/** File name of the card attachment, named by the design's study code: study-K7Q2.jpg. */
export function cardFileName(d: TileDesign): string {
  return fill(COPY.brief.cardFile, { code: studyCode(d) })
}

/** NUMU's copies carry the mark in the file name, so a saved picture still says it. */
export const teamFileName = (b: { mayShow: boolean }, file: string) => (b.mayShow ? file : `DO-NOT-PUBLISH-${file}`)

/** What the form tells the visitor. Stored with the lead and shown in the notification, as the contact route does. */
export const BRIEF_PERMISSION = 'reply to this request only'

export const esc = (value: string) => value.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!))
const FINISH_NAME: Record<FinishId, string> = { ivory: 'White', rust: 'Orange', dark: 'Brown' }
const FINISH_LETTER: Record<FinishId, string> = { ivory: 'W', rust: 'O', dark: 'B' }
const FINISH_BG: Record<FinishId, string> = { ivory: '#f5f1e8', rust: '#edcf9f', dark: '#6a3d28' }
const ARRANGEMENT_NAME = { single: 'All one finish', checker: 'Checker, two finishes', scatter: 'Scatter, mixed finishes', drift: 'Drift, White to Orange to Brown' } as const
const pct = (n: number) => `${Math.round(n * 100)}%`
const dash = (v: string) => v || 'not given'

function shapeLine(d: TileDesign) {
  const { shape } = d
  const a = getFamily(shape.primary).name
  if (!shape.secondary) return a
  return `${a} blended with ${getFamily(shape.secondary).name} (${shape.blendMode}, ${pct(shape.blend)} second family)`
}
function sizeLine(d: TileDesign) {
  const { size, wall } = d
  const base = size.outline === 'hexagon' ? `Hexagon, ${size.widthMm} mm across flats` : `${size.outline === 'square' ? 'Square' : 'Rectangle'} ${size.widthMm} × ${size.heightMm} mm`
  return `${base}, joint ${wall.jointMm} mm`
}
function finishLine(b: CleanBrief) {
  const { wall } = b.design
  const c = b.finishMap.counts
  const total = c.ivory + c.rust + c.dark
  const counts = `White ${c.ivory}, Orange ${c.rust}, Brown ${c.dark} (${total} tiles, ${b.finishMap.cols} × ${b.finishMap.rows} on the wall shown)`
  const detail = wall.arrangement === 'single' ? ` (${FINISH_NAME[wall.finish]})` : wall.arrangement === 'checker' ? ` (${FINISH_NAME[wall.checker[0]]} and ${FINISH_NAME[wall.checker[1]]})` : ''
  const hand = Object.keys(wall.overrides).length ? `, ${Object.keys(wall.overrides).length} tiles set by hand` : ''
  return `${ARRANGEMENT_NAME[wall.arrangement]}${detail}${hand}. ${counts}`
}

const area = (m2: number) => `${Number(m2.toFixed(m2 < 10 ? 2 : 1))} m²`
const metres = (mm: number) => Number((mm / 1000).toFixed(2))
const tiles = (n: number) => (n === 1 ? '1 whole tile' : `${n} whole tiles`)

/** One tile's face in m². A hexagon is measured across its flats. */
function tileAreaM2(d: TileDesign) {
  const { outline, widthMm: w, heightMm: h } = d.size
  return (outline === 'hexagon' ? (w * w * Math.sqrt(3)) / 2 : w * h) / 1e6
}

/** Whole tiles and m²: on the visitor's own wall if they gave its size, else on the wall in the picture. */
export function coverage(d: TileDesign, wallMm: readonly [number, number] | null, counts: FinishMix | null): [string, string] | null {
  if (wallMm) {
    const fit = fitWall(d.size, wallMm[0], wallMm[1], d.wall.jointMm)
    if (!fit.none) return ['Your wall', `${metres(wallMm[0])} × ${metres(wallMm[1])} m: ${tiles(fit.tileCount)}, ${area(fit.tiledAreaM2)}`]
  }
  const n = counts ? counts.ivory + counts.rust + counts.dark : 0
  return n ? ['Wall shown', `${tiles(n)}, ${area(n * tileAreaM2(d))}`] : null
}

/** The rows a visitor's email shows: name, finish, size, and tiles with m² where known. Safe HTML. */
export function designFacts(d: TileDesign, wallMm: readonly [number, number] | null, counts: FinishMix | null): [string, string][] {
  const { name, values } = specimenWords(d)
  const [finish, size] = values.split(COPY.label.sep)
  const wall = coverage(d, wallMm, counts)
  const rows: [string, string][] = [['Design', `${name}, study ${studyCode(d)}`], ['Finish', finish], ['Size', size], ...(wall ? [wall] : [])]
  return rows.map(([k, v]) => [esc(k), esc(v)])
}

function geometryRows(b: CleanBrief): [string, string][] {
  const { shape, size, wall } = b.design
  const m = b.mould
  const rows: [string, string][] = [
    ['Mould check', m.ok ? 'Within limits' : 'OUTSIDE LIMITS, review before quoting'],
    ['Max relief depth', `${m.maxDepthMm} mm`],
    ['Min convex radius', `${m.minConvexRadiusMm} mm`],
    ['Min concave radius', `${m.minConcaveRadiusMm} mm`],
    ['Narrowest feature', `${m.minFeatureMm} mm`],
    ['Min draft', `${m.minDraftDeg}°`],
    ['Edge radius', `${m.edgeRadiusMm} mm`],
    ['Notes', m.notes.length ? m.notes.join(' | ') : 'none'],
    ['Primary family', shape.primary === 'drawn' || shape.primary === 'custom' ? getFamily(shape.primary).name : shape.primary],
    ['Secondary family', shape.secondary ?? 'none'],
    ['Blend', `${shape.blend} (${shape.blendMode})`],
    ['Depth / softness', `${shape.depth} / ${shape.softness}`],
    ['Seed', String(shape.seed)],
  ]
  for (const [fam, values] of Object.entries(shape.controls)) {
    if (fam === 'drawn' || fam === 'custom') continue
    rows.push([`Controls: ${fam}`, Object.entries(values ?? {}).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'])
  }
  rows.push(
    ['Outline', size.outline],
    ['Width x height', `${size.widthMm} x ${size.heightMm} mm`],
    ['Joint', `${wall.jointMm} mm`],
    ['Arrangement', wall.arrangement],
    ['Shuffle seed', String(wall.shuffleSeed)],
    ['Mix (W/O/B)', `${wall.mix.ivory} / ${wall.mix.rust} / ${wall.mix.dark}`],
    ['Drift direction', wall.driftDirection],
    ['Hand-set tiles', String(Object.keys(wall.overrides).length)],
  )
  return rows
}

function mapRowsTopDown(b: CleanBrief): string[][] {
  const { cols, rows, cells } = b.finishMap
  const out: string[][] = []
  for (let r = rows - 1; r >= 0; r--) {
    const line: string[] = []
    for (let c = 0; c < cols; c++) {
      const f = cells[`${c},${r}`]
      line.push(f ? FINISH_LETTER[f] : '.')
    }
    out.push(line)
  }
  return out
}

const font = 'font-family:Helvetica,Arial,sans-serif;'
const heading = (t: string) => `<p style="margin:26px 0 8px;font-size:15px;line-height:22px;font-weight:bold;color:#1a1714;${font}">${esc(t)}</p>`
const small = (rows: [string, string][]) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;">${rows.map(([k, v]) => `<tr><td width="142" valign="top" style="width:142px;padding:3px 0;font-size:13px;line-height:19px;color:#62584d;${font}">${esc(k)}</td><td valign="top" style="padding:3px 0;font-size:13px;line-height:19px;color:#1a1714;word-break:break-word;${font}">${esc(v)}</td></tr>`).join('')}</table>`

const timingLabel = (timing: string) => timing === 'Exploring' ? 'Just exploring' : timing

/** What sales reads, in one fixed order, for the team email and the lead's notes. Empty facts are left out. */
function briefFacts(b: CleanBrief): [string, string][] {
  const words = specimenWords(b.design)
  const wall = coverage(b.design, b.wallMm, b.finishMap.counts)
  const rows: [string, string][] = [
    ['Name', b.name.replace(/[\r\n]+/g, ' ')],
    ['Company', b.company || emailDomain(b.email)],
    ['Email', b.email],
    ['Phone', b.phone],
    ['City', b.location],
    ['Project', b.projectType],
    ['Wall size', b.wallSize],
    ...(wall ? [[wall[0] === 'Your wall' ? 'Wall entered' : 'Wall shown', wall[1]] as [string, string]] : []),
    ['Timing', timingLabel(b.timing)],
    ['Design', `${words.name}, ${words.values.split(COPY.label.sep).join(', ')}, study ${studyCode(b.design)}`],
    ['Message', b.message],
    ['Design terms', `accepted, version ${b.designTerms}`],
  ]
  return rows.filter(([, v]) => v)
}

/** NUMU's own notification: who and what first, the picture next, the workshop's figures last. */
export function buildNumuEmail(b: CleanBrief, recorded: boolean | null = null): BuiltEmail {
  const name = b.name.replace(/[\r\n]+/g, ' ')
  const code = studyCode(b.design)
  const subject = `${publishMark(b.mayShow)} | ${fill(COPY.email.teamSubject, { name, place: [b.projectType, b.location].filter(Boolean).join(', '), code })}`.slice(0, 200)
  const wall = coverage(b.design, b.wallMm, b.finishMap.counts)
  const phone = b.phone.replace(/[^\d+]/g, '')
  const link = (href: string, text: string) => `<a href="${esc(href)}" style="color:#1a1714;">${esc(text)}</a>`
  const facts: [string, string][] = [
    ...briefFacts(b).map(([k, v]): [string, string] => [k,
      k === 'Email' ? link(`mailto:${v}`, v)
      : k === 'Phone' && phone ? link(`tel:${phone}`, v)
      : esc(v).replace(/\n/g, '<br>')]),
    ['Permission', BRIEF_PERMISSION],
    ...(recorded === null ? [] : [['Saved as lead', recorded ? 'yes' : 'NO, the database did not answer. Please add this lead by hand.'] as [string, string]]),
  ]

  const design: [string, string][] = [['Shape', shapeLine(b.design)], ['Tile', sizeLine(b.design)], ['Finishes', finishLine(b)]]
  const geometry = geometryRows(b)
  const grid = mapRowsTopDown(b)
  // Letters only while they fit; a wide wall keeps its colours and shrinks to the column.
  const letters = b.finishMap.cols <= 20
  const cellHtml = (letter: string) => {
    const f = (Object.keys(FINISH_LETTER) as FinishId[]).find(k => FINISH_LETTER[k] === letter)
    return `<td${f ? ` bgcolor="${FINISH_BG[f]}"` : ''} style="height:${letters ? 20 : 8}px;text-align:center;font-size:${letters ? 10 : 1}px;line-height:${letters ? 20 : 8}px;border:1px solid #d8d0c0;${f ? `background-color:${FINISH_BG[f]};` : ''}color:${f === 'dark' ? '#ffffff' : '#1a1714'};${font}">${f && letters ? letter : '&nbsp;'}</td>`
  }
  const mapHtml = grid.length
    ? `${heading('Finish map')}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;table-layout:fixed;border-collapse:collapse;">${grid.map(row => `<tr>${row.map(cellHtml).join('')}</tr>`).join('')}</table><p style="margin:8px 0 0;font-size:13px;line-height:19px;color:#62584d;${font}">W white, O orange, B brown. The top row is the top of the wall.</p>`
    : ''
  const img = (cid: string, alt: string) => `<img src="cid:${cid}" width="260" alt="${esc(alt)}" style="width:260px;max-width:100%;height:auto;border:0;margin:0 8px 12px 0;vertical-align:top;">`
  const files = `Attached: ${teamFileName(b, cardFileName(b.design))}, ${teamFileName(b, 'room.jpg')}${b.hasPhoto ? `, and the visitor’s wall photo, ${teamFileName(b, 'photo.jpg')}` : ''}.`

  const summary = [b.projectType, b.location, b.wallSize, timingLabel(b.timing)].filter(Boolean).join(', ')
  return {
    subject,
    ...visitorEmail({
      preview: esc(summary),
      title: esc(`New tile brief from ${name}`),
      paragraphs: [publishBox(b.mayShow), 'Reply to this email to answer them directly. They were told: “We’ll review your design and reply with next steps.”'],
      facts,
      button: { label: 'Open the design', href: esc(b.designLink) },
      after: [`${img(CID_CARD, fill(COPY.email.cardAlt, { code }))}${img(CID_ROOM, 'The tiles on a wall')}<br>${files}`],
      appendix: {
        html: `${heading('For the workshop')}${small([...design, ...geometry])}${mapHtml}`,
        text: [
          'FOR THE WORKSHOP', ...[...design, ...geometry].map(([k, v]) => `${k}: ${v}`),
          '', 'FINISH MAP (W white, O orange, B brown, top row = top of wall)', ...grid.map(r => r.join(' ')),
        ].join('\n'),
      },
      signed: false,
      footer: 'Sent from Design your tile on numu.bio. Internal, please do not forward outside NUMU.',
    }),
  }
}

/** The lead row's notes: the first line the contact route writes, then one labelled fact per line. */
export function briefNotes(b: CleanBrief, submittedAt = new Date()): string {
  return [
    publishLine(b.mayShow),
    `Website request: tile_brief. Page source tag: tile-designer. Submitted ${submittedAt.toISOString()}. Permission: ${BRIEF_PERMISSION}.`,
    ...briefFacts(b).map(([k, v]) => `${k}: ${v.replace(/\s*\n\s*/g, ' ')}`),
    ...(b.mould.ok ? [] : ['Mould check: OUTSIDE LIMITS, review before quoting']),
  ].join('\n').slice(0, 8000) + `\nDesign link: ${b.designLink}`
}

/** The picture and rows both visitor emails share. */
export function tileFigure(d: TileDesign) {
  const { name, values } = specimenWords(d)
  return { src: `cid:${CID_TILE}`, width: 300, alt: esc(`Drawing of your tile: ${name}, ${values.split(COPY.label.sep).join(', ')}`) }
}
/** Only when the visitor's own tile could not be drawn. */
const TILE_HERO = { image: 'tile', imageAlt: 'A white tile with a fluted relief, lit from the side' } as const

/** The confirmation. It opens with the visitor's own tile. `withPicture` is false when the tile could not be drawn. */
export function buildVisitorEmail(b: CleanBrief, withPicture = true): BuiltEmail {
  const first = greetingName(b.name)
  return {
    subject: fill(COPY.email.visitorSubject, { code: studyCode(b.design) }),
    ...visitorEmail({
      preview: COPY.email.next,
      title: 'We received your tile design',
      tileMail: true,
      paragraphs: [`${first ? `Thank you, ${esc(first)}.` : 'Thank you.'} ${COPY.email.next}`],
      ...(withPicture ? { image: 'header' as const, figure: tileFigure(b.design), figureFirst: true } : TILE_HERO),
      facts: designFacts(b.design, b.wallMm, b.finishMap.counts),
      button: { label: 'Reopen your design', href: esc(b.designLink) },
      after: ['If something changes, or you have a drawing or a photo of the wall, reply to this email.'],
      footer: 'You sent this design from https://www.numu.bio/design-your-tile. The picture is a visualisation study. NUMU, Dubai, UAE.',
    }),
  }
}
