/** When the invitation card may slide in. Kept apart from the page so it can be tested. */
export const READING_SECONDS = 35
/** Reading means the visitor scrolled within this many seconds. */
export const SCROLL_FRESH_SECONDS = 12

export type Moment = { visible: boolean; inFold: boolean; sinceScroll: number }
export const isReading = (m: Moment) => m.visible && m.inFold && m.sinceScroll <= SCROLL_FRESH_SECONDS

export type Obstacles = { seconds: number; seenBefore: boolean; formTouched: boolean; contactClicked: boolean; cookieQuestion: boolean; formInView: boolean; overlayOpen: boolean }
export const mayInvite = (o: Obstacles) => o.seconds >= READING_SECONDS && !o.seenBefore && !o.formTouched && !o.contactClicked && !o.cookieQuestion && !o.formInView && !o.overlayOpen
