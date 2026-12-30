import type { Drawing } from '../types'
import { simplify } from './simplify'

export const exampleDrawing: Drawing = {
  symmetry: 'none', wrap: false, base: 0.12,
  strokes: [-1, 0, 1].map(i => ({
    mode: 'raise', profile: 'dome', widthMm: i === 0 ? 72 : 54,
    height: i === 0 ? 1 : 0.72, soft: 0.65,
    pts: simplify(Array.from({ length: 81 }, (_, j) => {
      const t = j / 80
      return [i * (72 - 16 * Math.cos(Math.PI * t)) + 43 * Math.sin(2 * Math.PI * t - 0.6), 220 * t - 110]
    })),
  })),
}
