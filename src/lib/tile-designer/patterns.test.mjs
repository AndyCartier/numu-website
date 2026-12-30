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
const { NEW_FAMILIES, defaultControls, defaultDesignShape } = await import('./families.ts')
const { buildHeightfield } = await import('./heightfield.ts')
const { checkMould } = await import('./mouldCheck.ts')
const { decodeDesign, encodeDesign, sanitizeDesign } = await import('./share.ts')

const sizes = [
  { outline: 'square', widthMm: 300, heightMm: 300 },
  { outline: 'rectangle', widthMm: 350, heightMm: 200 },
  { outline: 'hexagon', widthMm: 250, heightMm: 250 },
]
const design = (shape = {}) => ({ v: 3, shape: { ...defaultDesignShape(), ...shape }, size: sizes[0], wall: defaultWall() })
const unpack = link => JSON.parse(Buffer.from(link, 'base64url').toString('utf8'))
const pack = values => Buffer.from(JSON.stringify(values)).toString('base64url')

test('each new family round trips in version 5', () => {
  assert.equal(NEW_FAMILIES.length, 16)
  for (const { id } of NEW_FAMILIES) {
    const controls = { [id]: defaultControls(id) }
    const primary = design({ primary: id, controls, borderMm: 0 })
    const secondary = design({ secondary: id, controls, reliefVersion: undefined })
    for (const d of [primary, secondary]) {
      const link = encodeDesign(d)
      assert.equal(unpack(link)[0], 5, id)
      assert.deepEqual(decodeDesign(link), sanitizeDesign(d), id)
      assert.equal(encodeDesign(decodeDesign(link)), link, id)
    }
  }
  for (const reliefVersion of [4, undefined]) {
    const d = design({ reliefVersion })
    const link = encodeDesign(d)
    assert.equal(unpack(link)[0], reliefVersion ?? 3)
    assert.equal(encodeDesign(decodeDesign(link)), link)
  }
})

test('malformed pattern links return null', () => {
  const valid = unpack(encodeDesign(design({ primary: 'weave', controls: { weave: defaultControls('weave') } })))
  const old = unpack(encodeDesign(design()))
  const invalid = [
    '',
    'no padding=',
    pack(null),
    pack(valid.slice(0, -1)),
    pack([5, ...old.slice(1), 4]),
    pack([4, ...valid.slice(1, -1)]),
  ]
  for (const [index, value] of [[0, 6], [1, 24], [2, -2], [6, '0.5'], [21, [[99, []]]], [21, [[9, ['size', 0.3, 'size', 0.5]]]], [24, 5]]) {
    const corrupt = [...valid]
    corrupt[index] = value
    invalid.push(pack(corrupt))
  }
  for (const link of invalid) assert.equal(decodeDesign(link), null, link)
})

test('Pebbles and Linked rings have smooth crests', () => {
  const size = { outline: 'square', widthMm: 400, heightMm: 400 }
  for (const primary of ['pebbles', 'rings']) {
    const shape = { ...defaultDesignShape(), primary, controls: {}, borderMm: 0, depth: 1 }
    const { data, nx, ny, cellMm } = buildHeightfield(shape, size)
    const peak = Math.max(...data)
    const sigma = 6 / cellMm
    const radius = Math.ceil(3 * sigma)
    const residual = new Float64Array(data.length)
    for (let j = radius; j < ny - radius; j++) {
      for (let i = radius; i < nx - radius; i++) {
        const k = j * nx + i
        let sum = 0, weight = 0
        for (let y = -radius; y <= radius; y++) {
          for (let x = -radius; x <= radius; x++) {
            const w = Math.exp(-(x * x + y * y) / (2 * sigma * sigma))
            sum += w * data[k + y * nx + x]
            weight += w
          }
        }
        residual[k] = data[k] - sum / weight
      }
    }

    // A round dome stands above its smoothed copy. Look for abrupt changes
    // in that difference inside the crest, away from the foot and tile edges.
    let count = 0, worst = 0
    const margin = radius + 1
    for (let j = margin; j < ny - margin; j++) {
      for (let i = margin; i < nx - margin; i++) {
        const k = j * nx + i
        if (data[k] < 0.75 * peak) continue
        const mean = (residual[k - 1] + residual[k + 1] + residual[k - nx] + residual[k + nx]) / 4
        worst = Math.max(worst, Math.abs(residual[k] - mean))
        count++
      }
    }
    assert.ok(count > 1000, primary)
    assert.ok(worst < 0.0035 * peak, `${primary} crest ripple ${worst} mm`)
  }
})

for (const { id } of NEW_FAMILIES) {
  test(`${id} passes mould checks on all outlines with and without a border`, () => {
    for (const size of sizes) {
      for (const borderMm of [0, 12]) {
        const shape = { ...defaultDesignShape(), primary: id, controls: {}, borderMm }
        const field = buildHeightfield(shape, size)
        const result = checkMould(field, shape, size)
        const context = JSON.stringify({ outline: size.outline, borderMm, ...result })
        assert.ok(result.ok, context)
        assert.ok(result.maxDepthMm > 0, context)
      }
    }
  })
}
