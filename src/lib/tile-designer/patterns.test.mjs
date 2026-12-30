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
const { PICKER_FAMILIES, NEW_FAMILIES, defaultControls, defaultDesignShape, selectFamily } = await import('./families.ts')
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
    for (const d of [primary, design({ primary: id, controls, reliefVersion: 4 }), secondary]) {
      const link = encodeDesign(d)
      assert.equal(unpack(link)[0], 5, id)
      assert.deepEqual(decodeDesign(link), sanitizeDesign(d), id)
      assert.equal(encodeDesign(decodeDesign(link)), link, id)
    }
  }
  for (const reliefVersion of [5, 4, undefined]) {
    const d = design({ reliefVersion })
    const link = encodeDesign(d)
    assert.equal(unpack(link)[0], reliefVersion === 5 ? 6 : reliefVersion ?? 3)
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
  for (const [index, value] of [[0, 6], [1, 24], [2, -2], [6, '0.5'], [21, [[99, []]]], [21, [[9, ['size', 0.3, 'size', 0.5]]]], [24, 6]]) {
    const corrupt = [...valid]
    corrupt[index] = value
    invalid.push(pack(corrupt))
  }
  for (const link of invalid) assert.equal(decodeDesign(link), null, link)
})

test('the first border step grows gradually from a flush tile', () => {
  for (const { id } of PICKER_FAMILIES) {
    const shape = { ...defaultDesignShape(), primary: id, borderMm: 0 }
    const size = sizes[0]
    const flush = buildHeightfield(shape, size, { cellMm: 3 })
    const step = { ...shape, borderMm: 0.24 }
    const field = buildHeightfield(step, size, { cellMm: 3 })
    const rms = Math.sqrt(field.data.reduce((sum, h, k) => sum + (h - flush.data[k]) ** 2, 0) / field.data.length)
    assert.ok(rms > 0 && rms < 0.7, `${id} first step ${rms} mm`)
    assert.ok(checkMould(field, step, size).ok, id)
  }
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

function checkJoins(field, size, label) {
  const { nx, ny, cellMm, continuation: { pad, data } } = field
  const at = (i, j) => data[(j + pad) * (nx + 2 * pad) + i + pad]
  for (let i = 0; i < nx; i++) {
    for (const j of [-1, 0, 1]) assert.equal(at(i, j), at(i, ny - 1 + j), label)
  }
  if (size.outline !== 'hexagon') {
    for (let j = 0; j < ny; j++) {
      for (const i of [-1, 0, 1]) assert.equal(at(i, j), at(nx - 1 + i, j), label)
    }
    return
  }
  // The slanted edges fall between grid samples.
  const sample = (x, y) => {
    const u = (nx - 1) / 2 + x / cellMm, v = (ny - 1) / 2 + y / cellMm
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j
    const line = row => (1 - a) * at(i, row) + a * at(i + 1, row)
    return (1 - b) * line(j) + b * line(j + 1)
  }
  const dy = size.widthMm / 2, dx = Math.sqrt(3) * dy
  for (let y = 0; y <= dy; y += 2) {
    const x = (size.widthMm - y) / Math.sqrt(3)
    for (const sign of [-1, 1]) {
      const gap = Math.abs(sample(x, sign * y) - sample(x - dx, sign * (y - dy)))
      assert.ok(gap < 0.25, `${label} gap ${gap}`)
    }
  }
}

for (const family of NEW_FAMILIES) {
  const { id } = family
  const shape = { ...defaultDesignShape(), ...selectFamily(defaultDesignShape(), id), depth: 0.5 }
  const repeats = !['whirl', 'drops', 'petals'].includes(id)
  test(`${id} presets and frame`, () => {
    assert.equal(shape.borderMm, 0)
    if (!repeats) assert.match(family.blurb, /one figure per tile/)
    if (['labyrinth', 'weave', 'whirl', 'drops', 'grain', 'craters'].includes(id)) assert.equal(family.controls.length, 3)
    else assert.ok([2, 3].includes(family.controls.length))
    assert.ok(family.presets.length >= 2 && family.presets.length <= 3)
    for (const { controls } of family.presets) {
      assert.deepEqual(Object.keys(controls).sort(), Object.keys(defaultControls(id)).sort())
      const d = design({ ...shape, controls: { [id]: controls } })
      assert.deepEqual(decodeDesign(encodeDesign(d)).shape.controls[id], controls)
    }
  })
  for (const { key } of family.controls) {
    const withValue = (value, borderMm) => ({ ...shape, borderMm, controls: { [id]: { [key]: value } } })
    test(`${id} ${key} clears the mould and meets its neighbours`, () => {
      for (const size of sizes) for (const borderMm of [0, 12]) for (const value of [0, 0.5, 1]) {
        const spec = withValue(value, borderMm)
        const field = buildHeightfield(spec, size)
        const result = checkMould(field, spec, size)
        const label = `${id} ${key} ${value} ${size.outline} frame ${borderMm}`
        assert.ok(result.ok && result.maxDepthMm > 0, `${label} ${JSON.stringify(result)}`)
        if (!borderMm && repeats) checkJoins(field, size, label)
      }
    })
    test(`${id} ${key} changes gradually`, () => {
      let previous, depth
      for (let i = 0; i <= 20; i++) {
        const { data } = buildHeightfield(withValue(i / 20, shape.borderMm), sizes[0])
        const peak = data.reduce((a, b) => Math.max(a, b), 0)
        if (previous) {
          const change = data.reduce((sum, h, k) => sum + Math.abs(h - previous[k]), 0) / data.length
          assert.ok(change <= 0.2 * Math.max(depth, peak), `step ${i} moved ${change} mm`)
        }
        previous = data
        depth = peak
      }
    })
  }
}
