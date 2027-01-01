import { decodeDesign, encodeDesign } from './share'
import { cleanView } from './linkView'
import type { TileDesign } from './types'

/**
 * The visitor's design kept in this browser, so a reload or a closed tab does not lose it.
 * Only the design (as its share string), the step, the wall size, the room and its light are kept. Never the visitor's photo,
 * never anything typed in the brief form. Everything read back is checked: a bad or old entry is ignored.
 */

export const SAVED_KEY = 'numu-td-design'
const SAVED_VERSION = 1
/** An entry unchanged for longer than this is removed when the page opens (the privacy page says so). */
export const SAVED_MAX_AGE_MS = 90 * 24 * 3600 * 1000
const STEPS = ['shape', 'size', 'finish', 'room', 'send'] as const
export type SavedStep = (typeof STEPS)[number]

export type SavedState = {
  /** The design's share string (share.ts encodeDesign). */
  d: string
  step: SavedStep
  visited: SavedStep[]
  /** The last ready room shown (an id from the room index), or null. */
  room: string | null
  light: string
  /** The wall entered on the Size step, in mm, and whether the joints follow it. Left out for the plain wall. */
  wallMm?: readonly [number, number]
  fit?: boolean
  /** The visitor had their own photo on screen. The photo itself is never kept. */
  photo: boolean
  /** The brief for this design was sent. */
  sent: boolean
  frameTouched?: boolean
  t: number
}

const ID = /^[a-z0-9-]{1,40}$/
const isStep = (v: unknown): v is SavedStep => typeof v === 'string' && (STEPS as readonly string[]).includes(v)

/** Reads a stored entry. Returns null if it is missing, broken, too old or its design cannot be decoded. */
export function parseSaved(raw: string | null, now = Date.now()): (SavedState & { design: TileDesign }) | null {
  if (!raw || raw.length > 20_000) return null
  try {
    const o: unknown = JSON.parse(raw)
    if (typeof o !== 'object' || o === null || Array.isArray(o)) return null
    const r = o as Record<string, unknown>
    if (r.v !== SAVED_VERSION || typeof r.d !== 'string' || typeof r.t !== 'number' || !Number.isFinite(r.t)) return null
    if (now - r.t > SAVED_MAX_AGE_MS || r.t - now > 60_000) return null
    const design = decodeDesign(r.d)
    if (!design) return null
    const step = isStep(r.step) ? r.step : 'shape'
    const { wallMm, fit } = cleanView({ wallMm: r.wallMm, fit: r.fit })
    const visited = Array.isArray(r.visited) ? STEPS.filter(s => (r.visited as unknown[]).includes(s)) : []
    if (!visited.includes(step)) visited.push(step)
    return {
      d: encodeDesign(design),
      design,
      step,
      visited: STEPS.filter(s => visited.includes(s) || s === 'shape'),
      room: typeof r.room === 'string' && ID.test(r.room) ? r.room : null,
      light: typeof r.light === 'string' && ID.test(r.light) ? r.light : 'day',
      ...(wallMm && { wallMm }),
      ...(fit && { fit }),
      photo: r.photo === true,
      sent: r.sent === true,
      ...(r.frameTouched === true && { frameTouched: true }),
      t: r.t,
    }
  } catch {
    return null
  }
}

export function serializeSaved(s: Omit<SavedState, 'd' | 't'> & { design: TileDesign }, now = Date.now()): string {
  const { design, ...rest } = s
  return JSON.stringify({ v: SAVED_VERSION, d: encodeDesign(design), ...rest, t: now })
}

/**
 * Storage can be blocked (private modes, settings): every call fails quietly.
 * An entry that cannot be used (too old, broken, from another version) is removed, not just ignored, so nothing older
 * than SAVED_MAX_AGE_MS stays in the browser once the designer has been opened again.
 */
export function readSaved(now = Date.now()): ReturnType<typeof parseSaved> {
  try {
    const raw = window.localStorage.getItem(SAVED_KEY)
    const saved = parseSaved(raw, now)
    if (raw !== null && !saved) clearSaved()
    return saved
  } catch { return null }
}
export function writeSaved(value: string) {
  try { window.localStorage.setItem(SAVED_KEY, value) } catch { /* nothing to keep it in */ }
}
export function clearSaved() {
  try { window.localStorage.removeItem(SAVED_KEY) } catch { /* nothing to clear */ }
}
