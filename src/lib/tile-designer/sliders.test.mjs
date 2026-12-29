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
const { FAMILIES, defaultDesignShape } = await import('./families.ts')
const { buildHeightfield } = await import('./heightfield.ts')
const { controlStops } = await import('./steps.ts')
const { checkMould } = await import('./mouldCheck.ts')
const { decodeDesign, encodeDesign } = await import('./share.ts')
const { defaultWall } = await import('./arrangement.ts')
const { createHash } = await import('node:crypto')

const size = { outline: 'square', widthMm: 300, heightMm: 300 }
const rms = (a, b) => Math.sqrt(a.reduce((sum, h, k) => sum + (h - b[k]) ** 2, 0) / a.length)

function assertGradual(ds) {
  const sorted = ds.toSorted((a, b) => a - b)
  const half = Math.floor(ds.length / 2)
  const median = (sorted[half] + sorted[ds.length - 1 - half]) / 2
  assert.ok(sorted[0] >= Math.max(0.005, 0.15 * median), 'dead stretch ' + ds.join(', '))
  assert.ok(sorted.at(-1) <= 3 * median, 'jump ' + ds.join(', '))
}

/** Relief contrast (spread of heights) and edge sharpness (typical slope). A mix of two patterns loses both. */
function crispness({ data, nx, ny, cellMm }) {
  let sum = 0, square = 0, slope = 0, n = 0
  for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const k = j * nx + i
    sum += data[k]
    square += data[k] ** 2
    slope += ((data[k + 1] - data[k - 1]) ** 2 + (data[k + nx] - data[k - nx]) ** 2) / (4 * cellMm * cellMm)
    n++
  }
  return [Math.sqrt(square / n - (sum / n) ** 2), Math.sqrt(slope / n)]
}

/** Between two crisp positions neither figure may sag. */
function assertNoGhost(values, label) {
  for (const t of [0, 1]) values.forEach((v, i) => {
    const before = Math.max(...values.slice(0, i + 1).map(x => x[t])), after = Math.max(...values.slice(i).map(x => x[t]))
    assert.ok(v[t] >= 0.82 * Math.min(before, after), `${label}: ${t ? 'edges soften' : 'relief fades'} at ${i}: ${values.map(x => x[t].toFixed(2))}`)
  })
}

test('small flush hexagons retain the full range of the profile controls', () => {
  const hex = { outline: 'hexagon', widthMm: 200, heightMm: 200 }
  for (const [id, key] of [['pillow', 'plan'], ['pillow', 'softness'], ['terrace', 'flow'], ['arc', 'ridge']]) {
    const ds = []
    let previous
    for (let i = 0; i <= 20; i++) {
      const shape = { ...defaultDesignShape(), primary: id, borderMm: 0 }
      if (id === 'arc') shape.softness = 1
      if (key === 'softness') shape.softness = i / 20
      else shape.controls = { [id]: { ...(id === 'arc' ? { scale: 0 } : {}), [key]: i / 20 } }
      const hf = buildHeightfield(shape, hex, { cellMm: 4 })
      assert.ok(checkMould(hf, shape, hex).ok)
      if (previous) ds.push(rms(previous, hf.data))
      previous = hf.data
    }
    assertGradual(ds)
  }
})

for (const [index, { id, controls }] of FAMILIES.entries()) {
  for (const border of [12, 0]) {
    const keys = [...controls.map(c => c.key), 'depth', 'softness', ...(border ? ['borderMm'] : []), 'fade', 'layer']
    for (const key of keys) {
      test(`${id} ${key} at border ${border} stays crisp and within limits`, t => {
        const at = value => {
          const shape = { ...defaultDesignShape(), primary: id, borderMm: border }
          if (key === 'layer' || key === 'fade') {
            shape.secondary = FAMILIES[(index + 1) % FAMILIES.length].id
            shape.blendMode = key
            shape.blend = value
          } else if (key === 'borderMm') shape.borderMm = 0.5 + 11.5 * value
          else if (key === 'depth' || key === 'softness') shape[key] = value
          else shape.controls = { [id]: { [key]: value } }
          return shape
        }
        const isControl = controls.some(c => c.key === key)
        const stops = isControl ? controlStops(at(0), id, key, size) : null
        const steps = stops ? 24 : key === 'borderMm' ? 23 : 20
        const fields = Array.from({ length: steps + 1 }, (_, i) => {
          const shape = at(i / steps)
          const hf = buildHeightfield(shape, size)
          const report = checkMould(hf, shape, size)
          assert.ok(report.ok, JSON.stringify({ shape, report }))
          return hf
        })
        const ds = fields.slice(1).map((f, i) => rms(fields[i].data, f.data))
        if (process.env.SLIDER_REPORT) t.diagnostic(JSON.stringify({ id, key, border, stops, ds }))
        if (stops) {
          // A stepped control: every stop is its own clear pattern and takes an even share of the slider.
          const moves = ds.flatMap((d, i) => (d > 0 ? [i + 1] : []))
          assert.ok(stops > 1)
          assert.equal(moves.length, stops - 1)
          moves.forEach((m, i) => assert.ok(Math.abs(m - (steps * (i + 1)) / stops) <= 1, 'uneven stops ' + moves))
          assert.ok(Math.min(...ds.filter(Boolean)) > 1, 'two stops look alike')
          // A slider that snaps to its stops reaches each of them.
          const seen = new Set(Array.from({ length: stops }, (_, i) => buildHeightfield(at(i / (stops - 1)), size).data.join()))
          assert.equal(seen.size, stops)
        } else assertGradual(ds)
        if (isControl) assertNoGhost(fields.map(crispness), `${id} ${key}`)
      })
    }
  }
}

test('layer at 0 is the first shape alone and grows from there', () => {
  for (const [i, { id }] of FAMILIES.entries()) {
    const shape = { ...defaultDesignShape(), primary: id, blendMode: 'layer', blend: 0 }
    const secondary = FAMILIES[(i + 3) % FAMILIES.length].id
    const alone = buildHeightfield(shape, size).data
    assert.deepEqual(buildHeightfield({ ...shape, secondary }, size).data, alone)
    assert.ok(rms(buildHeightfield({ ...shape, secondary, blend: 0.3 }, size).data, alone) > 0.4, id)
  }
})

test('every default and preset holds on every tile size', () => {
  const sizes = [[200, 200], [300, 300], [600, 300], [600, 200]].map(([widthMm, heightMm]) => ({ outline: widthMm === heightMm ? 'square' : 'rectangle', widthMm, heightMm }))
  sizes.push(...[200, 300].map(widthMm => ({ outline: 'hexagon', widthMm, heightMm: widthMm })))
  for (const { id, presets } of FAMILIES) for (const values of [{}, ...presets.map(p => p.controls)]) for (const s of sizes) for (const borderMm of [0, 12]) {
    const shape = { ...defaultDesignShape(), primary: id, borderMm, controls: { [id]: values } }
    const hf = buildHeightfield(shape, s, { cellMm: 4 })
    assert.ok(checkMould(hf, shape, s).ok, JSON.stringify({ id, values, s, borderMm }))
    assert.ok(crispness(hf)[0] > 0.8, 'flat ' + JSON.stringify({ id, values, s, borderMm }))
  }
})

test('old links keep the defaults they were made with', () => {
  const old = { ...defaultDesignShape(), controls: {} }
  delete old.reliefVersion
  for (const [id, values] of [['coffer', { pockets: 0.4 }], ['arc', { ridge: 0.5 }], ['quarter', { motifSize: 0.32 }]]) {
    const shape = { ...old, primary: id }
    assert.deepEqual(buildHeightfield(shape, size).data, buildHeightfield({ ...shape, controls: { [id]: values } }, size).data)
  }
})

test('small Voronoi cells retain irregularity and the large layout keeps its seed', () => {
  for (const cellSize of [0, 0.5, 1]) {
    const field = (seed, irregularity) => buildHeightfield({
      ...defaultDesignShape(), primary: 'voronoi', seed, controls: { voronoi: { cellSize, irregularity } },
    }, size).data
    const even = field(1, 0), loose = field(1, 1)
    assert.ok(rms(loose, field(2, 1)) > 1)
    assert.ok(rms(even, field(1, 0.5)) > rms(even, loose) * 0.5)
  }
})

test('new links carry the relief version and keep it through a round trip', () => {
  const d = { v: 3, shape: defaultDesignShape(), size, wall: defaultWall() }
  const link = encodeDesign(d)
  assert.equal(JSON.parse(Buffer.from(link, 'base64url'))[0], 4)
  assert.deepEqual(decodeDesign(link), d)
})

test('48 old links produce byte-identical height maps', () => {
  // Six fixtures per family. Each fingerprint covers every float from the previous engine.
  const expected = [
    '9a47b5a4af2a1922377551b8c6307205804d2708d293bab39bcb5f35deb97042',
    'dadd2d07039b43e1b7e19858f65c5da2b0600e4fb75ad6dfd2af4910f7b245b6',
    '5eb00a409b92a7af4154fcbdaad97facb8209ad4418021107245592357888522',
    '4783cb881d6ec597057266ae6336f0d156bfb9eb8f0d1113a44566341a1ae2bf',
    '1038a409df975c3cc10b8236117cac40e5a0d6f001b6065a8504ca379e539c5f',
    'e1e807ad0c36fda7535b3b3f18c780c5958ffa3b9c215afeda0d3824277f1e5d',
    '0f821d79517ecf2c1f56ab645d70346704f0bb20ebc41e417307d771134a61b0',
    'cd9260387e0c9ec8da43b6c21641118c904bd2deae1bbb9e1aaab5d5b9be3aab',
  ]
  for (const [i, { id, controls }] of FAMILIES.entries()) {
    const digest = createHash('sha256')
    for (let n = 0; n < 6; n++) {
      const version = i < 6 && n < 2 ? n + 1 : 3
      const secondary = n % 3 === 0 ? (i + 1) % (version < 3 ? 6 : 8) : -1
      const values = controls.flatMap(({ key }, j) => [key, ((n * 17 + j * 31) % 101) / 100])
      const raw = [version, i, secondary, 0.43, n % 2, 0.51, 0.37, 11 + n, n % 3, 6, n % 3 === 1 ? 4 : 6,
        2, 1, 0, 1, 6, 3, 1, 0, 1, 3, [[i, values]], []]
      if (version === 3) raw.push(n % 2 ? 0 : 8)
      const d = decodeDesign(Buffer.from(JSON.stringify(raw)).toString('base64url'))
      assert.deepEqual(decodeDesign(encodeDesign(d)), d)
      const hf = buildHeightfield(d.shape, d.size)
      digest.update(createHash('sha256').update(hf.data).digest('hex'))
    }
    assert.equal(digest.digest('hex'), expected[i], id)
  }
})
