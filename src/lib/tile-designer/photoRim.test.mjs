// node --test src/lib/tile-designer/photoRim.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { wallRim } from './photoRim.ts'

const W = 120, H = 100
/** A sofa (30..90 x 40..80) on a wall with a gentle falloff; the visitor's loop is 10 px too wide. */
function scene(sofa) {
  const data = new Uint8ClampedArray(4 * W * H), region = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, inSofa = x >= 30 && x < 90 && y >= 40 && y < 80
    const v = inSofa ? sofa : 225 - x * 0.15 + ((x * 7 + y * 13) % 5) - 2
    data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = v
    data[4 * i + 3] = 255
    region[i] = x >= 20 && x < 100 && y >= 30 && y < 90 ? 1 : 0
  }
  return { data, region, w: W, h: H, reach: 24 }
}
const at = (x, y) => y * W + x

test('the wall between the loop and the sofa goes, the sofa stays', () => {
  const s = scene(120)
  const cut = wallRim({ ...s, isWall: i => s.data[4 * i] > 190 })
  assert.equal(cut[at(24, 60)], 255)
  assert.equal(cut[at(60, 34)], 255)
  for (let y = 43; y < 77; y++) for (let x = 33; x < 87; x++) assert.equal(cut[at(x, y)], 0)
})

test('a white sofa on a white wall has no outline to find: nothing is taken away', () => {
  const s = scene(215)
  assert.equal(wallRim({ ...s, isWall: () => true }), null)
})

test('a loop drawn over the sofa itself never eats into it', () => {
  const s = scene(120)
  s.region = s.region.map((_, i) => (i % W >= 40 && i % W < 80 && i >= 45 * W && i < 75 * W ? 1 : 0))
  assert.equal(wallRim({ ...s, isWall: i => s.data[4 * i] > 190 }), null)
})
