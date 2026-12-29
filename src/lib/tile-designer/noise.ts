/**
 * Tile designer: small deterministic random helpers. Pure TS, no dependencies.
 * Everything here is seeded so a given ShapeSpec.seed always gives the same tile.
 */

/** Mulberry32: fast seeded PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = (Math.floor(seed) ^ 0x9e3779b9) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Integer lattice hash in [0, 1). Same inputs always give the same value. */
export function hash2i(i: number, j: number, seed: number): number {
  let h = Math.imul(i | 0, 0x27d4eb2d) ^ Math.imul(j | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

/** Smooth seeded low-frequency field built from a few random cosines. Range roughly -1..1. */
export function makeSoftField(seed: number, wavelengthMm: number, terms = 4): (x: number, y: number) => number {
  const rnd = mulberry32(seed * 7919 + 17)
  const comps: { kx: number; ky: number; ph: number; a: number }[] = []
  let norm = 0
  for (let t = 0; t < terms; t++) {
    const ang = rnd() * Math.PI * 2
    const k = (Math.PI * 2) / (wavelengthMm * (0.75 + rnd() * 0.6))
    const a = 1 / (1 + t * 0.6)
    comps.push({ kx: Math.cos(ang) * k, ky: Math.sin(ang) * k, ph: rnd() * Math.PI * 2, a })
    norm += a
  }
  return (x, y) => {
    let v = 0
    for (const c of comps) v += c.a * Math.cos(c.kx * x + c.ky * y + c.ph)
    return v / norm
  }
}
