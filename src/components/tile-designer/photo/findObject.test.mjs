import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findObject } from './findObject.mjs'

test('isolated disc gives an editable outline, blank and open regions decline', () => {
  const pixels = new Uint8ClampedArray(160 * 120 * 4)
  const find = () => findObject(pixels, 160, 120, [.5, .5], [[0,0],[1,0],[1,1],[0,1]])
  assert.equal(find(), null)
  for (let y = 0; y < 120; y++) {
    for (let x = 0; x < 160; x++) {
      if (Math.hypot(x - 80, y - 60) < 25) pixels.fill(255, (160*y+x)*4, (160*y+x+1)*4)
    }
  }
  const points = find()
  assert.ok(points.length >= 6 && points.length <= 24)
  for (const [x,y] of points) assert.ok(Math.abs(Math.hypot(x*160-80,y*120-60)-25) < 3)
  pixels.fill(255, 160*30*4, 160*90*4)
  assert.equal(find(), null)
})
