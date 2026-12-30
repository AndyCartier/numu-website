/** The version of /terms#tile-designs a visitor accepts when sending a design. Change it whenever that text changes. */
export const DESIGN_TERMS_VERSION = 'tile-designs-2026-12-30'
/** The mark NUMU sees first on every design: in the subject, at the top of the email, on the attached files and in the lead. */
export const DO_NOT_PUBLISH = 'DO NOT PUBLISH'
export const publishMark = (mayShow: boolean) => (mayShow ? 'MAY PUBLISH' : DO_NOT_PUBLISH)
export const publishLine = (mayShow: boolean) => mayShow
  ? 'MAY PUBLISH. The visitor agreed that NUMU shows this design online and on social media, with their name.'
  : 'DO NOT PUBLISH. The visitor did not give permission. Do not post, share or show this design publicly.'
/** The same line as a box at the top of NUMU's own email. */
export const publishBox = (mayShow: boolean) =>
  `<span style="display:block;padding:14px 16px;border:3px solid ${mayShow ? '#2f6b3a' : '#b3261e'};font-weight:bold;color:${mayShow ? '#2f6b3a' : '#b3261e'};">${publishLine(mayShow)}</span>`
export const DESIGN_TERMS_PATH = '/terms#tile-designs'
