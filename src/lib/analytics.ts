// Google Analytics 4 for numu.bio (stream "numu"). The ID is public by design.
// Nothing here may receive personal data: never pass an email, name or message to trackLead.
export const GA_ID = 'G-H6148CJJQ5'
export const CONSENT_KEY = 'numu-analytics'
const CONSENT_EVENT = 'numu-analytics-choice'

type Gtag = (...args: unknown[]) => void
declare global {
  interface Window { dataLayer?: unknown[]; gtag?: Gtag }
}

export type Choice = 'yes' | 'no'
/** 'ask' until a visitor in Europe answers; elsewhere analytics starts on, with an off switch on /privacy. */
export type AnalyticsState = 'on' | 'off' | 'ask'

let sessionChoice: Choice | null = null // used when storage is blocked

export function readAnalyticsState(): AnalyticsState {
  let choice = sessionChoice
  try {
    const saved = localStorage.getItem(CONSENT_KEY)
    if (saved === 'yes' || saved === 'no') choice = saved
  } catch { /* Storage is optional. */ }
  if (choice) return choice === 'yes' ? 'on' : 'off'
  return /^(Europe\/|Atlantic\/(Reykjavik|Canary|Madeira|Azores|Faroe)|Asia\/(Nicosia|Famagusta))/.test(Intl.DateTimeFormat().resolvedOptions().timeZone ?? '') ? 'ask' : 'on'
}

export function setAnalyticsChoice(choice: Choice) {
  sessionChoice = choice
  try { localStorage.setItem(CONSENT_KEY, choice) } catch { /* Keeps the session choice. */ }
  window.dispatchEvent(new Event(CONSENT_EVENT))
}

export function subscribeAnalyticsState(callback: () => void) {
  window.addEventListener(CONSENT_EVENT, callback)
  window.addEventListener('storage', callback)
  return () => {
    window.removeEventListener(CONSENT_EVENT, callback)
    window.removeEventListener('storage', callback)
  }
}

/** Only the public site reports, so local work and previews never pollute the numbers. */
export function isMeasuredHost(host: string) {
  return host === 'numu.bio' || host === 'www.numu.bio' || process.env.NEXT_PUBLIC_GA_TEST === '1'
}

export function setGoogleAnalytics(on: boolean) {
  Object.assign(window, { [`ga-disable-${GA_ID}`]: !on })
  if (!on || window.gtag) return
  // A personal /grow link carries an access token in the address: do not measure that visit.
  if (new URLSearchParams(location.search).has('guide')) return
  window.dataLayer = window.dataLayer ?? []
  // gtag.js reads the `arguments` object itself, so this cannot be a rest-parameter function.
  window.gtag = function gtag() { window.dataLayer!.push(arguments) }
  window.gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' })
  window.gtag('js', new Date())
  window.gtag('config', GA_ID, { allow_google_signals: false, allow_ad_personalization_signals: false })
  const script = document.createElement('script')
  script.async = true
  script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`
  document.head.appendChild(script)
}

/** Call only after the server confirmed the request. */
export function trackLead(leadType: string, leadSource: string) {
  window.gtag?.('event', 'generate_lead', { lead_type: leadType, lead_source: leadSource })
}
