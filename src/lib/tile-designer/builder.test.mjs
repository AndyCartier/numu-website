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

const { packFacts } = await import('./leadPack.ts')
const { defaultWall } = await import('./arrangement.ts')
const { defaultDesignShape } = await import('./families.ts')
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

const { builderField, starters, surprise } = await import('./builder.ts')
const tile = recipe => design({ primary: 'custom', borderMm: 0, recipe })

function check(recipe, size, cellMm) {
  const { shape } = tile(recipe)
  const field = buildHeightfield(shape, size, { cellMm })
  const report = checkMould(field, shape, size)
  assert.ok(report.ok, JSON.stringify({ recipe, report }))
  const { nx, ny, cellMm: c, continuation: { pad, data } } = field
  assert.ok(data.every(Number.isFinite) && field.data.some(z => z > 0.05), JSON.stringify(recipe))
  function sample(x, y) {
    const u = (nx - 1) / 2 + x / c, v = (ny - 1) / 2 + y / c
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j
    const k = (j + pad) * (nx + 2 * pad) + i + pad
    const line = p => data[p] * (1 - a) + data[p + 1] * a
    return (1 - b) * line(k) + b * line(k + nx + 2 * pad)
  }
  const { widthMm: w, heightMm: h } = size
  const compare = (x, y, dx, dy) => {
    const gap = Math.abs(sample(x, y) - sample(x - dx, y - dy))
    assert.ok(gap <= 0.001, `gap ${gap} at ${x},${y}`)
  }
  for (let i = 0; i <= 256; i++) {
    const t = i / 256
    if (size.outline === 'hexagon') {
      const y = t * w / 2
      compare((t - 0.5) * w / Math.sqrt(3), w / 2, 0, w)
      for (const sign of [-1, 1]) compare((w - y) / Math.sqrt(3), sign * y, w * Math.sqrt(3) / 2, sign * w / 2)
    } else {
      compare(w / 2, (t - 0.5) * h, w, 0)
      compare((t - 0.5) * w, h / 2, 0, h)
    }
  }
  return field.data
}

for (const base of sizes) test(`200 finished repeats on ${base.outline}`, () => {
  let seed = 13193
  const random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 2 ** 32
  for (let i = 0; i < 200; i++) {
    const widthMm = 200 + (Math.floor(i / 5) % 9) * 50
    const heightMm = base.outline === 'rectangle' ? 800 - widthMm : widthMm
    const size = i % 5 ? base : { ...base, widthMm, heightMm }
    const recipe = surprise(random)
    const d = { ...tile(recipe), size }
    const restored = decodeDesign(encodeDesign(d))
    assert.deepEqual(restored?.shape.recipe, recipe)
    const data = check(recipe, size, 2.5)
    if (i % 40 === 0) assert.deepEqual(buildHeightfield(restored.shape, size).data, data)
  }
})

for (const [name, recipe] of Object.entries(starters)) test(name, () => {
  for (const size of sizes) check(recipe, size, 2.5)
  const { height } = builderField(recipe, { outline: 'square', widthMm: 400, heightMm: 400 })
  // A crease would give different one-sided slopes even at very small steps.
  const e = 0.001
  for (let y = -80; y <= 80; y += 2) for (let x = -80; x <= 80; x++) {
    const jump = Math.abs(height(x + e, y) + height(x - e, y) - 2 * height(x, y)) / e
    assert.ok(jump < 0.0002, `slope jump ${jump} at ${x},${y}`)
  }
})

test('the enquiry names the pattern', () => {
  const d = tile(starters['Dots into blocks'])
  assert.match(JSON.stringify(packFacts(d)), /Your own pattern/)
})

test('broken recipes and links are rejected', () => {
  const recipe = starters['Rings plus dots']
  const d = tile(recipe)
  const code = encodeDesign(d)
  const packed = unpack(code)
  for (const invalid of [null, {}, { ...recipe, height: Infinity }, { ...recipe, size: NaN },
    { ...recipe, change: ['size', 'size'] }, { ...recipe, grid: 'constructor' }, { ...recipe, second: 'other' }]) {
    assert.equal(sanitizeDesign(tile(invalid)), null)
  }
  for (const invalid of [[], null, {}, 'bad', [...packed[25], 0, 1, 2], [...packed[25], 9],
    packed[25].map(() => 1e99), packed[25].map(() => -1)]) {
    assert.equal(decodeDesign(pack([...packed.slice(0, 25), invalid])), null)
  }
  assert.equal(decodeDesign(code.slice(0, -1)), null)
  assert.equal(decodeDesign('!'), null)
})
