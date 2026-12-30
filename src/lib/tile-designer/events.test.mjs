import test from 'node:test'
import assert from 'node:assert/strict'
import { createTileTracker } from './events.ts'
import { isMeasuredHost } from '../analytics.ts'

function visit(t) {
  const calls = []
  globalThis.window = { location: { hostname: 'numu.bio' }, gtag: (...args) => calls.push(args) }
  t.after(() => { delete globalThis.window })
  const gate = { isMeasuredHost, readAnalyticsState: () => 'on' }
  return { calls, gate, track: createTileTracker(gate) }
}

test('only fixed words and exact argument lists are accepted', t => {
  const { calls, track } = visit(t)
  track('unknown', 'shape')
  track('tile_intro', 'opened')
  track('tile_intro', 'shown', 'extra')
  track('tile_step', 'unknown')
  track('tile_wall', 'shape')
  track('tile_form', 'unknown', 'sent')
  track('tile_form', 'email', 'unknown')
  track('tile_form', 'brief', 'sent', 'extra')
  track('tile_step', { toString: () => 'shape' })
  assert.deepEqual(calls, [])
})

test('one event per distinct milestone in each visit', t => {
  const { calls, gate, track } = visit(t)
  const expected = [
    ...['shape', 'relief', 'border', 'size', 'finish', 'room', 'photo', 'send'].map(step => ['event', 'tile_step', { step }]),
    ...['shown', 'started'].map(action => ['event', 'tile_intro', { action }]),
    ...['photo_started', 'wall_marked', 'object_added'].map(action => ['event', 'tile_wall', { action }]),
    ...['brief', 'email'].flatMap(form => ['opened', 'sent'].map(action => ['event', 'tile_form', { form, action }])),
  ]
  for (const [, event, fields] of expected) {
    track(event, ...Object.values(fields))
    track(event, ...Object.values(fields))
  }
  assert.deepEqual(calls, expected)
  createTileTracker(gate)('tile_step', 'shape')
  assert.deepEqual(calls.at(-1), expected[0])
  assert.equal(calls.length, expected.length + 1)
})

test('no replay or failures when consent, host or tag prevents measurement', t => {
  const { calls, gate, track } = visit(t)
  for (const state of ['ask', 'off']) {
    gate.readAnalyticsState = () => state
    track('tile_intro', 'shown')
    track('tile_step', 'shape')
  }
  gate.readAnalyticsState = () => 'on'
  gate.isMeasuredHost = () => false
  track('tile_intro', 'started')
  track('tile_wall', 'wall_marked')
  gate.isMeasuredHost = isMeasuredHost
  const tag = window.gtag
  delete window.gtag
  track('tile_form', 'brief', 'opened')
  window.gtag = () => { throw Error('blocked') }
  track('tile_form', 'brief', 'sent')
  window.gtag = tag
  track('tile_step', 'shape')
  assert.deepEqual(calls, [['event', 'tile_step', { step: 'shape' }]])
})
