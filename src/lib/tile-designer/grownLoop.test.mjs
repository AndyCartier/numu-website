import test from 'node:test'
import assert from 'node:assert/strict'
import { allowGrowthFilm } from './grownLoop.ts'

test('growth stays still until ready and respects motion and data preferences', () => {
  assert.equal(allowGrowthFilm(false, false, false), false)
  assert.equal(allowGrowthFilm(true, true, false), false)
  assert.equal(allowGrowthFilm(true, false, true), false)
  assert.equal(allowGrowthFilm(true, false, false), true)
})
