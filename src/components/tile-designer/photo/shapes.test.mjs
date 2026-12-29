import { test } from 'node:test'
import assert from 'node:assert/strict'
import { add, move, insert, remove, hit, overlaps, outline, fillMask } from './shapes.ts'
const wall = [[0, 0], [100, 0], [100, 100], [0, 100]], size = { w: 200, h: 200 }
const s = add(wall, size, 0)
test('closed rectangle, insertion and bounds', () => {
  assert.deepEqual(s.points, [[35, 35], [65, 35], [65, 65], [35, 65]])
  assert.deepEqual(remove(insert(s, 3, [35, 50]), 4), s)
  assert.equal(remove(remove(s, 0), 0).points.length, 3)
  let many = s
  for (let i = 0; i < 50; i++) many = insert(many, 0, [50, 35])
  assert.equal(many.points.length, 40)
  assert.deepEqual(move(s, 0, [-100, 500], size).points[0], [0, 200])
  assert.deepEqual(move(s, -1, [200, 200], size).points[0], [170, 170])
  assert.ok(!overlaps(move(s, -1, [100, 100], size), wall))
  assert.ok(overlaps(move(s, -1, [60, 60], size), wall))
})
test('point priority, grip, closing edge and curved outline', () => {
  assert.equal(hit(s, [40, 40], 10, true).kind, 'point')
  assert.equal(hit(s, [50, 50], 5, true).kind, 'grip')
  assert.equal(hit(s, [50, 50], 5, false).kind, 'inside')
  assert.deepEqual(hit(s, [35, 50], 5, true), { kind: 'edge', index: 3 })
  const soft = { ...s, soft: true }
  assert.deepEqual(outline(soft).filter((_, i) => i % 16 === 0).map(v => v.p), s.points)
  assert.equal(hit(soft, [50, 31], 1, true).kind, 'edge')
})
test('separate nonzero fills with feather and subtractive eraser', () => {
  const calls = []
  globalThis.Path2D = class { }
  const ctx = { save() { }, restore() { }, drawImage(img) { calls.push([img, this.globalCompositeOperation]) }, fillRect() { }, fill(_, rule) { calls.push([rule, this.filter]) } }
  fillMask({ getContext: () => ctx }, [s, s], 'brush', 'eraser')
  assert.deepEqual(calls, [['brush', undefined], ['nonzero', 'blur(1.5px)'], ['nonzero', 'blur(1.5px)'], ['eraser', 'screen']])
})
