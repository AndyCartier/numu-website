// node --test src/lib/tile-designer/relief.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import * as R from './relief.mjs'

const make = (shape, pattern, more = {}) => ({ shape, pattern, ...R.PATTERNS[pattern].start, seed: 7, edge: 'run', finish: 'ivory', gap: 4, layout: 'turned', ...more })

for (const shape of Object.keys(R.SHAPES)) for (const pattern of Object.keys(R.PATTERNS)) {
  const [lo, hi] = R.PATTERNS[pattern].density
  test(`${shape} ${pattern}: stays inside the mould limits at every extreme`, () => {
    for (const density of [lo, hi]) for (const vary of [0, 100]) for (const soft of [0, 100]) for (const edge of ['run', 'flat']) {
      const d = make(shape, pattern, { density, vary, soft, edge, depth: 40 }), r = R.relief(d)
      assert.ok(r.H.every(Number.isFinite))
      assert.ok(r.draft >= R.LIMITS.minDraft, `wall angle ${r.draft}`)
      assert.ok(r.relief <= R.depthCap(d) + 0.01, `relief ${r.relief}`)
      assert.deepEqual(R.decode(R.encode(d)), d)
    }
  })
  test(`${shape} ${pattern}: STL is closed and has the expected volume`, () => {
    const r = R.relief(make(shape, pattern)), v = new DataView(R.stl(r, 4)), edges = new Map()
    let volume = 0
    for (let i = 0, n = v.getUint32(80, true); i < n; i++) {
      const q = [0, 1, 2].map(k => [0, 1, 2].map(c => v.getFloat32(84 + 50 * i + 12 + 12 * k + 4 * c, true))), s = q.map(p => p.map(x => x.toFixed(3)).join())
      const [a, b, c] = q
      volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
      for (let k = 0; k < 3; k++) { const e = s[k] + '|' + s[(k + 1) % 3]; edges.set(e, (edges.get(e) || 0) + 1) }
    }
    for (const [e, n] of edges) { const [a, b] = e.split('|'); assert.ok(n === 1 && edges.get(b + '|' + a) === 1, 'open edge') }
    const expected = (R.LIMITS.base + r.mean) * r.shape.area * 1e6
    assert.ok(Math.abs(volume - expected) / expected < 0.01)
  })
}

test('a mistyped design code is refused', () => {
  const code = R.encode(make('square', 'cells'))
  assert.equal(R.decode(code.replace(/.$/, c => (c === '0' ? '1' : '0'))), null)
  assert.equal(R.decode('hello'), null)
})
