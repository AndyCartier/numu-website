import { representativeFinish } from './arrangement'
import { encodePng, renderRelief } from './reliefPng'
import type { TileDesign } from './types'

const PAD = 40

/** Smooth noise, 0..1, from a hashed lattice. Fixed, so the same design always gives the same picture. */
function noise(x: number, y: number, seed: number) {
  const at = (i: number, j: number) => {
    let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 1274126177)
    h = Math.imul(h ^ (h >>> 13), 1103515245)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295
  }
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j
  const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v)
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b
}
const grainHeight = (x: number, y: number) => noise(x / 5, y / 5, 1) + 0.55 * noise(x / 2.4, y / 2.4, 2)

/**
 * The tile for the visitor emails, drawn on the server from the checked design alone: the link preview's drawing with
 * a light surface grain. PNG, base64. The ground is transparent, so a mail app that darkens the page shows no second
 * square around it. Null if it cannot be drawn: the email then goes without it.
 */
export function drawTile(design: TileDesign): string | null {
  try {
    const draw = (g: number) => renderRelief(design.shape, design.size, representativeFinish(design.wall), { px: 560, pad: PAD, ground: [g, g, g] })
    // Drawn on black and on white, the difference is how much ground shows through: the tile's edge and its shadow.
    const black = draw(0), white = draw(255)
    // The light comes from the upper left, so the shadow needs no room on the left.
    const cut = PAD - 4, width = black.width - cut, { height } = black
    const out = new Uint8Array(width * height * 4)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const from = (y * black.width + x + cut) * 3, to = (y * width + x) * 4
      const alpha = 1 - (white.rgb[from] - black.rgb[from]) / 255
      if (alpha <= 0) continue
      const grain = 1 + 0.16 * (grainHeight(x + 1, y + 1) - grainHeight(x - 1, y - 1))
      for (let c = 0; c < 3; c++) out[to + c] = Math.min(255, Math.round((black.rgb[from + c] / alpha) * grain))
      out[to + 3] = Math.round(alpha * 255)
    }
    return Buffer.from(encodePng(width, height, out, 4)).toString('base64')
  } catch { return null }
}
