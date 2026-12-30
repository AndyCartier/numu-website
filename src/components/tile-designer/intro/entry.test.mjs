import test from 'node:test'
import assert from 'node:assert/strict'
import { opensDesigner } from './entry.ts'

test('new visitors see the film, including with unrelated campaign parameters', () => {
  assert.equal(opensDesigner({}, null, null), false)
  assert.equal(opensDesigner({ utm_medium: 'social' }, null, null), false)
  for (const saved of ['{', 'null', '{}', '{"d":""}']) assert.equal(opensDesigner({}, saved, null), false)
})

test('shared designs and short links always open the tool', () => {
  for (const d of ['abc', '', ['abc', 'xyz']]) assert.equal(opensDesigner({ d }, null, null), true)
  for (const utm_medium of ['short_link', ['social', 'short_link']]) {
    assert.equal(opensDesigner({ utm_medium }, null, null), true)
  }
})

test('a saved tile or an earlier Start is enough on its own', () => {
  assert.equal(opensDesigner({}, JSON.stringify({ d: 'abc', step: 'shape' }), null), true)
  assert.equal(opensDesigner({}, null, '1'), true)
  assert.equal(opensDesigner({}, '{', '1'), true)
})
