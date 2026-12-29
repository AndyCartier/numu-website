/**
 * "First light": the opening of the close-up as pure functions of time, so the live timeline, the manual dev
 * clock and any check script all compute the same frame.
 *
 * t is in ms from the first close-up frame. The light is in the tile's own frame (TileCloseUp setIntro
 * convention). The start keeps the concept's offsets from the resting light: azimuth + 56, elevation 2.
 */
import type { IntroState } from '../TileCloseUp'

/** The resting close-up light (STUDIO_LIGHT in TileCloseUp.tsx). setIntro(null) returns to exactly this. */
export const RESTING_LIGHT = { azimuthDeg: 155, elevationDeg: 30 } as const

export const INTRO = {
  hold: 150,
  /** "Shaped by you." hands over to the design's name. */
  handover: 1950,
  /** Last frame of the light; everything is settled from here. */
  settled: 2350,
  /** Done: the hook calls setIntro(null) and reports phase 'done'. */
  end: 2400,
  azimuthOffset: 56,
  startElevation: 2,
} as const

const clamp01 = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u)
const smootherstep = (u: number) => u * u * u * (u * (u * 6 - 15) + 10)
const easeInOutSine = (u: number) => -(Math.cos(Math.PI * u) - 1) / 2
const easeInOutCubic = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2)
const lerp = (a: number, b: number, k: number) => a + (b - a) * k

export type FinalLight = { finalAzimuthDeg: number; finalElevationDeg: number }

/** The intro state at t ms. At t >= INTRO.settled it equals the resting state exactly. */
export function introAt(t: number, f: FinalLight): Required<IntroState> {
  const s = t - INTRO.hold
  return {
    rise: smootherstep(clamp01(s / 1800)),
    azimuthDeg: lerp(f.finalAzimuthDeg + INTRO.azimuthOffset, f.finalAzimuthDeg, easeInOutSine(clamp01(s / 2200))),
    elevationDeg: lerp(INTRO.startElevation, f.finalElevationDeg, easeInOutCubic(clamp01(s / 2200))),
    light: easeInOutSine(clamp01(s / 1500)),
  }
}
