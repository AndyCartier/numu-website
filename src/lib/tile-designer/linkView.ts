import { PLAIN_WALL_MM } from './layout'

/**
 * How a design was being looked at when its link was made: the wall, fit to wall, the room and its light.
 * These ride beside ?d= as their own short parameters, so the design string, its study code and every older link stay
 * as they are. Whatever is missing or does not read is left out, and the page then opens the way it always did.
 */
export type LinkView = { wallMm?: readonly [number, number]; fit?: boolean; room?: string; light?: string }

/** A room or light id in a link: the rooms index uses short lowercase ids. */
export const ROOM_PARAM = /^[a-z][a-z0-9-]{0,23}$/
export const DEFAULT_LIGHT = 'day'
/** The largest wall the Size step takes, in mm. */
export const WALL_LIMIT_MM = [12_000, 8_000] as const
const KEYS = ['w', 'fit', 'r', 'l'] as const

/** Checks a view from a link, from the browser's storage or from a form. Never throws. */
export function cleanView(raw: unknown): LinkView {
  if (typeof raw !== 'object' || raw === null) return {}
  const { wallMm, fit, room, light } = raw as Record<string, unknown>
  const view: LinkView = {}
  if (Array.isArray(wallMm) && wallMm.length === 2 && wallMm.every((v, i) => Number.isInteger(v) && v >= 1 && v <= WALL_LIMIT_MM[i])
    && !wallMm.every((v, i) => v === PLAIN_WALL_MM[i])) view.wallMm = [wallMm[0], wallMm[1]]
  if (fit === true) view.fit = true
  if (typeof room === 'string' && ROOM_PARAM.test(room)) view.room = room
  if (typeof light === 'string' && ROOM_PARAM.test(light)) view.light = light
  return view
}

type Params = { get(name: string): string | null }

export function readView(q: Params): LinkView {
  const wall = /^(\d{1,5})x(\d{1,5})$/.exec(q.get('w') ?? '')
  return cleanView({ wallMm: wall ? [Number(wall[1]), Number(wall[2])] : undefined, fit: q.get('fit') === '1', room: q.get('r'), light: q.get('l') })
}

/** The view as link parameters. The plain wall, no fitting and daylight are what a link opens on, so they add nothing. */
export function viewQuery(raw: unknown): string {
  const { wallMm, fit, room, light } = cleanView(raw)
  return [
    wallMm && `&w=${wallMm[0]}x${wallMm[1]}`, fit && '&fit=1', room && `&r=${room}`, light && light !== DEFAULT_LIGHT && `&l=${light}`,
  ].filter(Boolean).join('')
}

/** Puts the view into an address that carries a design, or takes it out. */
export function setViewParams(q: URLSearchParams, view: LinkView | null) {
  for (const k of KEYS) q.delete(k)
  if (view) new URLSearchParams(viewQuery(view)).forEach((v, k) => q.set(k, v))
}
