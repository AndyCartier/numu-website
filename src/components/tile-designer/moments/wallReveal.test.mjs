// node --test src/components/tile-designer/moments/wallReveal.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWallReveal, REVEAL_MS } from './wallReveal.ts'

const wall = Array.from({ length: 60 }, (_, i) => ({ x: i % 10, y: Math.floor(i / 10) }))
const all = r => wall.map((_, i) => r.shown(i))

test('starts at one tile, only ever fills up, and ends with all in time', () => {
  const r = createWallReveal()
  assert.equal(r.start(wall, 34, false), true)
  r.advance(1)
  let before = all(r)
  assert.deepEqual(before.flatMap((v, i) => (v ? [i] : [])), [34])
  let t = 1
  while (r.active()) {
    r.advance(t += 16)
    const now = all(r)
    now.forEach((v, i) => assert.ok(v >= before[i], `tile ${i} went back`))
    before = now
    assert.ok(t < REVEAL_MS + 40, 'too long')
  }
  assert.ok(before.every(v => v === 1))
})

test('a touch ends it at once, and it does not play again', () => {
  const r = createWallReveal()
  r.start(wall, 0, false)
  r.advance(1); r.advance(17)
  r.finish()
  assert.ok(all(r).every(v => v === 1))
  assert.equal(r.start(wall, 0, false), false)
})

test('reduced motion and a single tile show the final picture', () => {
  for (const [tiles, calm] of [[wall, true], [wall.slice(0, 1), false]]) {
    const r = createWallReveal()
    assert.equal(r.start(tiles, 0, calm), false)
    assert.ok(r.done() && r.shown(0) === 1)
  }
})

test('the wave follows physical distance, independent of instance order', () => {
  const r = createWallReveal()
  r.start([{ x: 8, y: 0 }, { x: 0, y: 0 }, { x: 0, y: -2 }, { x: 2, y: 0 }], 1, false)
  r.advance(0)
  r.advance(450)
  assert.equal(r.shown(1), 1)
  assert.ok(r.shown(2) > 0 && r.shown(2) < 1)
  assert.equal(r.shown(2), r.shown(3))
  assert.equal(r.shown(0), 0)
})

test('10 fps and a suspended tab both finish on elapsed time, even from timestamp zero', () => {
  assert.ok(REVEAL_MS <= 1400)
  for (const step of [100, 1400]) {
    const r = createWallReveal()
    r.start(wall, 34, false)
    for (let t = 0; t < REVEAL_MS; t += step) {
      r.advance(t)
      assert.ok(r.active())
    }
    r.advance(REVEAL_MS)
    assert.ok(r.done() && all(r).every(v => v === 1))
  }
})
