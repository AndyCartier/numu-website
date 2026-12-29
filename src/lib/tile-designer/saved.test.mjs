// node --test src/lib/tile-designer/saved.test.mjs
// The design kept in the browser (saved.ts): only what is checked comes back, and nothing about a photo but a flag.
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('.') && !/\.[cm]?[jt]s$/.test(spec)) {
      try { return next(`${spec}.ts`, ctx) } catch { /* fall through */ }
    }
    return next(spec, ctx)
  },
})

const { parseSaved, serializeSaved, readSaved, SAVED_KEY, SAVED_MAX_AGE_MS } = await import('./saved.ts')
const { encodeDesign } = await import('./share.ts')
const { defaultDesignShape } = await import('./families.ts')
const { defaultWall } = await import('./arrangement.ts')

const design = { v: 2, shape: { ...defaultDesignShape(), primary: 'cell', controls: {} }, size: { outline: 'rectangle', widthMm: 600, heightMm: 300 }, wall: { ...defaultWall(), finish: 'rust' } }
const entry = { design, step: 'room', visited: ['shape', 'size', 'finish', 'room'], room: 'gallery', light: 'evening', photo: true, sent: false }
const NOW = 1_800_000_000_000

test('a kept design comes back as it was', () => {
  const back = parseSaved(serializeSaved(entry, NOW), NOW + 1000)
  assert.ok(back)
  assert.equal(back.d, encodeDesign(design))
  assert.equal(back.design.shape.primary, 'cell')
  assert.equal(back.design.size.widthMm, 600)
  assert.equal(back.design.wall.finish, 'rust')
  assert.equal(back.step, 'room')
  assert.deepEqual(back.visited, ['shape', 'size', 'finish', 'room'])
  assert.equal(back.room, 'gallery')
  assert.equal(back.light, 'evening')
  assert.equal(back.photo, true)
})

test('the entry never holds a picture, only the design string and plain fields', () => {
  const raw = serializeSaved(entry, NOW)
  assert.ok(raw.length < 1000)
  assert.ok(!/data:image|base64/.test(raw))
  assert.deepEqual(Object.keys(JSON.parse(raw)).sort(), ['d', 'light', 'photo', 'room', 'sent', 'step', 't', 'v', 'visited'])
})

test('broken, foreign, old or future entries are ignored', () => {
  assert.equal(parseSaved(null), null)
  assert.equal(parseSaved('not json'), null)
  assert.equal(parseSaved('[]'), null)
  assert.equal(parseSaved(JSON.stringify({ v: 9, d: encodeDesign(design), t: NOW }), NOW), null)
  assert.equal(parseSaved(JSON.stringify({ v: 1, d: 'xx', t: NOW }), NOW), null)
  assert.equal(parseSaved(serializeSaved(entry, NOW), NOW + SAVED_MAX_AGE_MS + 1), null)
  assert.equal(parseSaved(serializeSaved(entry, NOW + 3600_000), NOW), null)
  assert.equal(parseSaved('x'.repeat(30_000)), null)
})

test('unknown steps, rooms and lights fall back safely', () => {
  const raw = JSON.stringify({ v: 1, d: encodeDesign(design), step: 'pay', visited: ['send', 'nope'], room: '../x', light: '<b>', photo: 'yes', sent: 1, t: NOW })
  const back = parseSaved(raw, NOW)
  assert.ok(back)
  assert.equal(back.step, 'shape')
  assert.deepEqual(back.visited, ['shape', 'send'])
  assert.equal(back.room, null)
  assert.equal(back.light, 'day')
  assert.equal(back.photo, false)
  assert.equal(back.sent, false)
})

test('opening the designer deletes an entry older than 90 days, and keeps a recent one', () => {
  const store = new Map()
  globalThis.window = { localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) } }
  try {
    store.set(SAVED_KEY, serializeSaved(entry, NOW))
    assert.ok(readSaved(NOW + SAVED_MAX_AGE_MS - 1000))
    assert.ok(store.has(SAVED_KEY))
    assert.equal(readSaved(NOW + SAVED_MAX_AGE_MS + 1), null)
    assert.equal(store.has(SAVED_KEY), false)
    store.set(SAVED_KEY, 'not json')
    assert.equal(readSaved(NOW), null)
    assert.equal(store.has(SAVED_KEY), false)
    assert.equal(readSaved(NOW), null)
  } finally { delete globalThis.window }
})
