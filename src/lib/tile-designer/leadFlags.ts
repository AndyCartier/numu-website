// Printing works independently of email and its offers.
const DEV = process.env.NODE_ENV !== 'production'

// The production switch for "Email me my design". OFF unless the variable is exactly "on" when the site is built.
// Before switching on: consent wording checked, a working email key, one real test.
const EMAIL_MY_DESIGN_LIVE = process.env.NEXT_PUBLIC_TILE_EMAIL_MY_DESIGN === 'on'

export const LEAD_FLAGS = {
  designSheet: true,
  emailMyDesign: DEV || EMAIL_MY_DESIGN_LIVE,
  offerOnRoom: DEV || EMAIL_MY_DESIGN_LIVE,
  offerAfterChanges: DEV,
  offerOnSend: DEV || EMAIL_MY_DESIGN_LIVE,
  teamCopy: DEV || EMAIL_MY_DESIGN_LIVE,
} as const

/** Separate changes (each after a pause) before the one-line offer appears. A slider drag counts once. */
export const LEAD_CHANGES_BEFORE_OFFER = 6
/** Quiet time, in ms, that ends one change and lets the next one count. */
export const LEAD_CHANGE_GAP_MS = 1200
