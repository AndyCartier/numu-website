import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('.') && !/\.[cm]?[jt]s$/.test(spec)) {
      try { return next(spec + '.ts', ctx) } catch { /* use normal resolution */ }
    }
    return next(spec, ctx)
  },
})

const { defaultWall } = await import('./arrangement.ts')
const { PICKER_FAMILIES, getFamily, defaultDesignShape, selectFamily } = await import('./families.ts')
const { buildHeightfield } = await import('./heightfield.ts')
const { checkMould } = await import('./mouldCheck.ts')
const { decodeDesign, designLink, encodeDesign, sanitizeDesign } = await import('./share.ts')

const sizes = [
  { outline: 'square', widthMm: 300, heightMm: 300 },
  { outline: 'rectangle', widthMm: 350, heightMm: 200 },
  { outline: 'hexagon', widthMm: 250, heightMm: 250 },
]
const design = (shape = {}) => ({ v: 3, shape: { ...defaultDesignShape(), ...shape }, size: sizes[0], wall: defaultWall() })
const unpack = link => JSON.parse(Buffer.from(link, 'base64url').toString('utf8'))
const pack = values => Buffer.from(JSON.stringify(values)).toString('base64url')

const { exampleDrawing } = await import('./drawing/example.ts')
const { drawingField } = await import('./drawing/field.ts')
const { simplify } = await import('./drawing/simplify.ts')
const { designCaption } = await import('./captions.ts')
const { packFacts } = await import('./leadPack.ts')
const tile = (drawing = exampleDrawing) => design({ primary: 'drawn', drawing, borderMm: 0 })
const stroke = { mode: 'raise', profile: 'dome', widthMm: 60, height: 1, soft: 0.5, pts: [[0, 0]] }
const drawing = (...strokes) => ({ symmetry: 'none', wrap: false, base: 0.25, strokes })
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`)

test('family, plain tile, caption and pack', () => {
  assert.deepEqual(getFamily('drawn').controls, [])
  assert.equal(PICKER_FAMILIES.some(f => f.id === 'drawn'), false)
  assert.equal(selectFamily(defaultDesignShape(), 'drawn').borderMm, 0)
  assert.match(designCaption({ design: tile(), scene: { kind: 'closeUp' }, code: 'A2B3' }), /Your drawing/)
  assert.equal(packFacts(tile())[0][1], 'Your drawing')
  const bare = design({ primary: 'drawn', borderMm: 0 })
  for (const d of [bare, tile(drawing())]) {
    assert.deepEqual(decodeDesign(encodeDesign(d)), d)
    assert.ok(buildHeightfield(d.shape, d.size).data.every(z => z === 0))
  }
})

test('exact links for all brushes and both version 6 layouts', () => {
  const d = tile({ ...drawing(stroke,
    { ...stroke, mode: 'carve', profile: 'plateau', widthMm: 31, height: 1 / 3, pts: [[-280, 0], [300, 30]] },
    { ...stroke, mode: 'erase', profile: 'groove', soft: 0, pts: Array(400).fill([10, -20]) }),
    symmetry: 'six', wrap: true })
  for (const [value, length] of [[design(), 24], [d, 26], [tile(), 26]]) {
    const link = encodeDesign(value)
    assert.equal(unpack(link)[0], 6)
    assert.equal(unpack(link).length, length)
    assert.deepEqual(decodeDesign(link), value)
    assert.equal(encodeDesign(decodeDesign(link)), link)
  }
})

test('pointer thinning keeps corners and compact links', () => {
  assert.deepEqual(simplify([[0, 0], [1, 0.3], [10, 0], [10, 9.7]]), [[0, 0], [10, 0], [10, 10]])
  const strokes = Array.from({ length: 15 }, (_, i) => ({
    ...stroke, pts: simplify(Array.from({ length: 401 }, (_, j) => [j * 0.6 - 120, i * 10 - 70 + 50 * Math.sin(j / 50 + i)])),
  }))
  const d = tile(drawing(...strokes))
  assert.ok(designLink(d, 'https://numu.bio').length < 2000)
  assert.deepEqual(decodeDesign(encodeDesign(d)), d)
})

test('reject malformed drawing links', () => {
  const packed = unpack(encodeDesign(tile(drawing({ ...stroke, height: 0, soft: 0 }))))
  const payload = [...Buffer.from(packed[25], 'base64')]
  const bad = [
    null, 42, '', '!', 'A'.repeat(8004), payload.slice(1), payload.slice(0, -1), [...payload, 0],
    ...[[0, 9], [2, 8], [3, 121], [4, 9], [5, 29], [5, 121], [8, 0]].map(([i, v]) => payload.with(i, v)),
    ...[1, 6, 7, 8, 9, 10].map(i => [...payload.slice(0, i), 255, 127, ...payload.slice(i + 1)]),
    [...payload.slice(0, 8), 145, 3, ...Array(802).fill(0)],
    [0, 0, 8, ...Array(8).fill([0, 60, 0, 0, 144, 3, ...Array(800).fill(0)]).flat()],
  ]
  for (const [i, value] of bad.entries()) {
    const body = Array.isArray(value) ? Buffer.from(value).toString('base64').replace(/=+$/, '') : value
    assert.equal(decodeDesign(pack(packed.with(25, body))), null, String(i))
  }
  for (const [slot, value] of [[0, 5], [1, 0], [2, packed[1]], [7, 0.1], [9, 4.5], [24, 6]]) {
    assert.equal(decodeDesign(pack(packed.with(slot, value))), null)
  }
})

test('server validation uses the same limits', () => {
  for (const change of [
    { mode: 'add' }, { profile: 'square' }, { soft: NaN }, { height: 1.01 }, { widthMm: 30.5 },
    { widthMm: 29 }, { widthMm: 121 }, { pts: [] }, { pts: [[2, 1]] }, { pts: [[302, 0]] },
    { pts: [['2', 4]] }, { pts: [[2, 4, 6]] }, { pts: Array(401).fill([0, 0]) },
  ]) assert.equal(sanitizeDesign(tile(drawing({ ...stroke, ...change }))), null)
  for (const change of [
    { symmetry: 'both' }, { wrap: 1 }, { base: -1 }, { strokes: Array(121).fill(stroke) },
    { strokes: Array(8).fill({ ...stroke, pts: Array(400).fill([0, 0]) }) },
  ]) assert.equal(sanitizeDesign(tile({ ...drawing(stroke), ...change })), null)
  assert.equal(sanitizeDesign(design({ secondary: 'drawn' })), null)
  assert.equal(sanitizeDesign(design({ drawing: exampleDrawing })), null)
})

test('symmetry copies, ordered brushes and cached edits', () => {
  const d = drawing({ ...stroke, pts: [[60, 20]] })
  const at = symmetry => drawingField({ ...d, symmetry }, sizes[0]).height
  near(at('none')(-60, 20), d.base)
  near(at('mirror')(-60, 20), 1)
  near(at('four')(-20, 60), 1)
  const six = at('six')
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3
    near(six(60 * Math.cos(a) - 20 * Math.sin(a), 60 * Math.sin(a) + 20 * Math.cos(a)), 1, 0.01)
  }
  const carve = { ...stroke, mode: 'carve' }
  const edit = drawing(stroke, carve)
  const first = drawingField(edit, sizes[0])
  near(first.height(0, 0), 0)
  edit.strokes[1] = { ...stroke, mode: 'erase' }
  near(drawingField(edit, sizes[0]).height(0, 0), edit.base)
  edit.strokes.push(stroke)
  near(drawingField(edit, sizes[0]).height(0, 0), 1)
  near(first.height(0, 0), 0)
  near(drawingField(drawing(carve, stroke), sizes[0]).height(0, 0), 1)
})

test('wrapped relief agrees across all neighbour translations', () => {
  for (const size of sizes) {
    const { widthMm: w, heightMm: h } = size
    const shifts = size.outline === 'hexagon'
      ? [[0, h], [w * Math.sqrt(3) / 2, h / 2], [-w * Math.sqrt(3) / 2, h / 2]]
      : [[w, 0], [0, h]]
    for (const [x, y] of shifts) {
      const d = drawing({ ...stroke, pts: [[x / 2, y / 2]] })
      const { height } = drawingField({ ...d, wrap: true }, size)
      assert.ok(height(-x / 2, -y / 2) > 0.95)
      near(drawingField(d, size).height(-x / 2, -y / 2), d.base)
      for (let i = -10; i <= 10; i++) {
        const u = x / 2 + i * y / h, v = y / 2 - i * x / w
        near(height(u, v), height(u - x, v - y))
      }
    }
  }
})

test('millimetre moves are gradual and seed independent after filtering', () => {
  const field = (x, seed) => {
    const d = tile(drawing({ ...stroke, pts: [[x, -90], [x, 90]] }))
    return buildHeightfield({ ...d.shape, seed }, d.size).data
  }
  const left = field(0, 1), mid = field(1, 1), right = field(2, 1)
  assert.deepEqual(mid, field(1, 100))
  const diff = Math.max(...mid.map((v, i) => Math.abs(v - left[i])))
  assert.ok(diff > 0.1 && diff < 1.5)
  assert.ok(Math.max(...mid.map((v, i) => Math.abs(v - (left[i] + right[i]) / 2))) < 0.2)
})

test('random reliefs pass the mould check on every outline', () => {
  let state = 27
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32
  const pick = list => list[Math.floor(random() * list.length)]
  const coord = () => Math.round(random() * 96 - 48) * 2
  for (const size of sizes) for (let n = 1; n <= 60; n++) {
    const strokes = Array.from({ length: n }, () => ({
      mode: pick(['raise', 'carve', 'erase']), profile: pick(['dome', 'plateau', 'groove']),
      widthMm: 30 + Math.floor(91 * random()), height: random(), soft: random(),
      pts: Array.from({ length: 1 + Math.floor(random() * 7) }, () => [coord(), coord()]),
    }))
    const d = { ...drawing(...strokes), base: random(), symmetry: pick(['none', 'mirror', 'four', 'six']), wrap: n % 2 === 1 }
    const shape = { ...tile(d).shape, depth: random(), softness: random(), borderMm: n === 5 ? 12 : 0 }
    const report = checkMould(buildHeightfield(shape, size, { cellMm: n % 15 === 1 ? 4 : 8 }), shape, size)
    assert.ok(report.ok, JSON.stringify(report))
  }
})
