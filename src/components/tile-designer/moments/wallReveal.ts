/**
 * The visitor's wall filling up from a single tile on Send. Timing only: which tiles show, and how far each has come.
 * The view draws them; once `done`, it draws its ordinary picture, so the wall at rest is the same as without this file.
 */
export const REVEAL_MS = 1100
/** One tile's own arrival. The rest of the time is the spread across the wall. */
const TILE_MS = 320

export type Centre = { x: number; y: number }

const smooth = (t: number) => t * t * (3 - 2 * t)

/** When each tile starts, in ms: 0 for the first one, then outwards by distance from it. */
export function revealStarts(centres: readonly Centre[], first: number): number[] {
  const from = centres[first]
  if (!from) return centres.map(() => 0)
  const far = centres.map(c => Math.hypot(c.x - from.x, c.y - from.y))
  const most = Math.max(...far)
  return far.map(d => (most > 0 ? (REVEAL_MS - TILE_MS) * (d / most) ** 0.8 : 0))
}

export function createWallReveal() {
  let state: 'waiting' | 'running' | 'done' = 'waiting'
  let starts: number[] = []
  let first = 0, ms = 0
  let startedAt: number | undefined
  const finish = () => { state = 'done' }
  return {
    active: () => state === 'running',
    done: () => state === 'done',
    /** Starts once per visit. False: draw the ordinary picture. */
    start(centres: readonly Centre[], firstTile: number, reducedMotion: boolean) {
      if (state !== 'waiting') return false
      if (reducedMotion || centres.length < 2) { finish(); return false }
      starts = revealStarts(centres, firstTile)
      first = firstTile
      state = 'running'
      return true
    },
    /** Any scroll, touch, key or control ends it on the final picture. */
    finish,
    advance(now: number) {
      if (state !== 'running') return
      startedAt ??= now
      ms = Math.max(ms, now - startedAt)
      if (ms >= REVEAL_MS) finish()
    },
    /** 0 = not there yet, 1 = in place. The first tile is there from the start. */
    shown(tile: number) {
      if (state !== 'running' || tile === first) return 1
      return smooth(Math.min(1, Math.max(0, (ms - starts[tile]) / TILE_MS)))
    },
  }
}
