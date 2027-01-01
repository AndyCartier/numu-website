import { visitorEmail } from '../growEmails'
import { designFacts, esc, tileFigure, type BuiltEmail } from './briefEmail'
import { COPY, fill } from './copy'
import { PACK_PERMISSION, packTeamFacts, type CleanLead } from './leadPack'
import { publishBox, publishMark } from './designTerms'
import { studyCode } from './share'

const M = COPY.lead.mail

/** What "Email me my design" sends. The only picture of the design is the one the server drew from it. */
export function buildPackEmail(lead: CleanLead, withPicture = true): BuiltEmail {
  const { wall } = lead
  const wallMm = wall?.wallWidthMm && wall.wallHeightMm ? [wall.wallWidthMm, wall.wallHeightMm] as const : null
  return {
    subject: fill(COPY.email.packSubject, { code: studyCode(lead.design) }),
    ...visitorEmail({
      preview: M.preview,
      title: M.title,
      tileMail: true,
      paragraphs: [`${M.greetingNone} ${M.lede}`],
      ...(withPicture ? { figure: tileFigure(lead.design) } : {}),
      facts: designFacts(lead.design, wallMm, wall?.counts ?? null),
      button: { label: M.reopen, href: esc(lead.designLink) },
      after: [
        ...(lead.sheetLink ? [`To print it or pass it on, <a href="${esc(lead.sheetLink)}" style="color:#3d352c;">open the design sheet</a>.`] : []),
        M.next,
      ],
      footer: M.why,
    }),
  }
}

/** A short note to the NUMU inbox, no pictures, so the team sees each pack as it goes out. */
export function buildPackTeamEmail(lead: CleanLead): BuiltEmail {
  const code = studyCode(lead.design)
  return {
    subject: `${publishMark(false)} | ${fill(COPY.email.packTeamSubject, { email: lead.email, code })}`.slice(0, 200),
    ...visitorEmail({
      preview: 'Email only, no brief yet.',
      title: 'Someone asked for their tile design by email',
      paragraphs: [publishBox(false), 'They asked for a copy of their design only, and the page promised this one email. Wait for their reply before you write to them.'],
      facts: [
        ['Email', `<a href="mailto:${esc(lead.email)}" style="color:#1a1714;">${esc(lead.email)}</a>`],
        ['Name', esc(lead.name || 'not given')], ['Role', esc(lead.role || 'not given')],
        ...packTeamFacts(lead).map(([k, v]) => [esc(k), esc(v)] as [string, string]),
        ['Permission', PACK_PERMISSION],
      ],
      button: { label: 'Open the design', href: esc(lead.designLink) },
      signed: false,
      footer: 'Sent from Design your tile on numu.bio. Internal, please do not forward outside NUMU.',
    }),
  }
}
