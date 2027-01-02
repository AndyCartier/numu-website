// node --test src/lib/tile-designer/linkView.test.mjs
// What a shared link carries beside the design: the wall, fit to wall, the room and its light.
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('.') && !/\.[cm]?[jt]s(on)?$/.test(spec)) {
      try { return next(`${spec}.ts`, ctx) } catch { /* fall through */ }
    }
    return next(spec, ctx)
  },
})
const { cleanView, readView, setViewParams, viewQuery } = await import('./linkView.ts')
const { knownView } = await import('./knownView.ts')
const { decodeDesign, designLink, encodeDesign } = await import('./share.ts')
const { PLAIN_WALL_MM } = await import('./layout.ts')
const { parseSaved, serializeSaved } = await import('./saved.ts')
const { defaultDesignShape } = await import('./families.ts')
const { defaultWall } = await import('./arrangement.ts')

const design = { v: 3, shape: defaultDesignShape(), size: { outline: 'square', widthMm: 300, heightMm: 300 }, wall: defaultWall() }
const view = { wallMm: [4200, 2650], fit: true, room: 'lobby', light: 'evening' }
const params = link => new URL(link).searchParams

test('a link opens on the same wall, fit, room and light, and on the same design', () => {
  const q = params(designLink(design, 'https://x.example', view))
  assert.deepEqual(readView(q), view)
  assert.equal(encodeDesign(decodeDesign(q.get('d'))), encodeDesign(design))
})

test('a link without a view, or with the one every link opens on, is the link it always was', () => {
  const plain = `https://x.example/design-your-tile?d=${encodeDesign(design)}`
  assert.equal(designLink(design, 'https://x.example'), plain)
  assert.equal(designLink(design, 'https://x.example', { wallMm: PLAIN_WALL_MM, fit: false, light: 'day' }), plain)
  assert.deepEqual(readView(params(plain)), {})
})

test('anything that does not read is left out, each part on its own', () => {
  for (const w of ['', '0x100', '12001x100', '100x8001', '1e3x100', '-5x100', '100', '100x100x1', '99999999x1', '<b>x1']) {
    assert.deepEqual(readView(new URLSearchParams({ w, fit: 'yes', r: '../etc', l: 'evening' })), { light: 'evening' }, w)
  }
  for (const raw of [null, undefined, 'x', 7, [], { wallMm: ['4200', 2650], fit: 1, room: {}, light: 'DAY' }, { wallMm: [1.5, 2] }]) assert.deepEqual(cleanView(raw), {})
  assert.equal(viewQuery({ room: 'a&b=c', light: '"><script>' }), '')
})

test('the server keeps only a room we have and a light it has', () => {
  assert.deepEqual(knownView(view), view)
  assert.deepEqual(knownView({ ...view, room: 'elsewhere', light: 'noon' }), { wallMm: [4200, 2650], fit: true })
})

test('the view goes in and out of an address without touching the rest', () => {
  const q = new URLSearchParams('d=abc&utm_source=x&w=1x1')
  setViewParams(q, view)
  assert.equal(q.toString(), 'd=abc&utm_source=x&w=4200x2650&fit=1&r=lobby&l=evening')
  setViewParams(q, null)
  assert.equal(q.toString(), 'd=abc&utm_source=x')
})

test('the browser keeps the wall and the fit, and an older or odd entry still opens', () => {
  const entry = { design, step: 'room', visited: ['shape', 'room'], room: 'lobby', light: 'day', photo: false, sent: false }
  const back = parseSaved(serializeSaved({ ...entry, wallMm: view.wallMm, fit: true }))
  assert.deepEqual([back.wallMm, back.fit], [view.wallMm, true])
  assert.equal(parseSaved(serializeSaved(entry)).wallMm, undefined)
  assert.equal(parseSaved(serializeSaved({ ...entry, wallMm: [0, 9e9] })).wallMm, undefined)
})

test('a fitted wall keeps every row and column after a link', async () => {
  const { fitWall, layoutWall } = await import('./layout.ts')
  for (const width of [200, 300, 400]) for (let w = 1400; w < 4200; w += 131) {
    const size = { outline: 'square', widthMm: width, heightMm: width }, fit = fitWall(size, w, 1600, 3, 'fit')
    if (fit.none) continue
    // As changeSize in TileDesigner.tsx rounds it.
    const jointMm = Math.floor(fit.jointMm * 1000) / 1000
    const back = decodeDesign(encodeDesign({ ...design, size, wall: { ...design.wall, jointMm } }))
    assert.equal(layoutWall(size, w, 1600, back.wall.jointMm).cells.length, layoutWall(size, w, 1600, fit.jointMm).cells.length, `${width} on ${w}`)
  }
})
