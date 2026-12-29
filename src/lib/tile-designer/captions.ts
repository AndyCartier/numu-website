import { COPY, specimenWords } from './copy'
import { getFamily } from './families'
import type { TileDesign } from './types'

/**
 * Suggested captions for NUMU's own posts of designer renders ("Design of the week"), for the studio page.
 * The calm voice of the site: short sentences, what is on the picture, nothing more. Every caption says it is a
 * visualisation study and where to shape one. Never: performance claims (sound, fire, water), proof or tests,
 * how tiles are made, sustainability claims, counts or clients. captions.test.mjs checks every combination.
 */

export type CaptionScene =
  | { kind: 'closeUp' }
  | { kind: 'room'; roomId: string; roomName: string; lightId: string }

const ROOM_PLACE: Record<string, string> = {
  lobby: 'on the reception wall of a hotel lobby',
  living: 'on a living room wall',
  restaurant: 'along the dining wall of a restaurant',
  bedroom: 'behind a bed',
  workplace: 'on a meeting room wall',
  gallery: 'on a plain gallery wall',
}
const LIGHT: Record<string, string> = { day: 'in daylight', evening: 'in the evening', night: 'at night' }

const OPENINGS = ['Design of the week.', 'This week from the tile designer.', 'A study from the tile designer.']
const CLOSE_UP = ['Seen close up, under a low studio light.', 'Close up, with the light raking across the face.', 'One tile, close up.']

/** A small stable choice from the study code, so the same post always gets the same words. */
function pick<T>(list: readonly T[], code: string, salt: number) {
  let h = salt
  for (const ch of code) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return list[h % list.length]
}

export function designCaption(input: { design: TileDesign; preset?: string; scene: CaptionScene; code: string }): string {
  const { design, preset, scene, code } = input
  const w = specimenWords(design)
  const fam = getFamily(design.shape.primary)
  const [tone, size] = [w.values.split(COPY.label.sep)[0], w.values.split(COPY.label.sep).slice(1).join(COPY.label.sep)]
  const title = preset && !design.shape.secondary ? `${w.name}, ${preset}` : w.name
  const where = scene.kind === 'closeUp'
    ? pick(CLOSE_UP, code, 7)
    : `Shown ${ROOM_PLACE[scene.roomId] ?? `in a ${scene.roomName.toLowerCase()}`}, ${LIGHT[scene.lightId] ?? 'in its own light'}.`
  return [
    pick(OPENINGS, code, 3),
    `${title}. ${tone}, ${size}.`,
    fam.blurb,
    where,
    `Visualisation study ${code}.`,
    'Shape your own at numu.bio/design-your-tile',
  ].join(' ')
}

/** Words a caption must never contain (checked by captions.test.mjs). Lower case, matched as word starts. */
export const CAPTION_BANNED = [
  'acoustic', 'sound', 'noise', 'absorb', 'echo', 'fire', 'flame', 'retardant', 'proof', 'waterproof', 'certif', 'test',
  'grown', 'grow', 'mould', 'mold', 'cast', 'press', 'cure', 'bake', 'heat', 'inoculat', 'substrate', 'process', 'factory',
  'sustainab', 'eco', 'carbon', 'biodegrad', 'compost', 'green', 'natural', 'healthy', 'award', 'client', 'best', 'first',
  'only', 'guarantee', 'mycelium',
]
