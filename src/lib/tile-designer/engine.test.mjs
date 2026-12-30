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
const { checkMould } = await import('./mouldCheck.ts')
const { MOULD } = await import('./limits.ts')
const { buildTileGeometry, outlineSignedDistance, tileBounds } = await import('./geometry.ts')
const { layoutWall, fitWall, cellAtPoint } = await import('./layout.ts')
const { defaultWall, assignFinishes, countFinishes } = await import('./arrangement.ts')
const { maxField, fieldSize } = await import('./relief.mjs')

const square = { outline: 'square', widthMm: 300, heightMm: 300 }
const rectangle = { outline: 'rectangle', widthMm: 350, heightMm: 200 }
const hex = { outline: 'hexagon', widthMm: 250, heightMm: 250 }
const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`)

function checked(shape, size, cellMm) {
  const hf = buildHeightfield(shape, size, { cellMm })
  const m = checkMould(hf, shape, size)
  assert.ok(m.ok, JSON.stringify({ shape, size, m }))
  assert.ok(m.maxDepthMm > 0 && m.maxDepthMm <= MOULD.maxDepthMm)
  assert.ok(m.minDraftDeg >= MOULD.minDraftDeg && m.minFeatureMm >= MOULD.minFeatureMm)
  assert.ok(Math.min(m.minConvexRadiusMm, m.minConcaveRadiusMm) >= MOULD.minRadiusMm)
  assert.ok(m.edgeRadiusMm >= MOULD.edgeRadiusMm)
  assert.ok(hf.data.every((z, k) => Number.isFinite(z) && z >= 0 && (hf.mask[k] || z === 0)))
  return hf
}

for (const { id, controls, presets } of FAMILIES) {
  test(id + ' meets limits across control endpoints, presets and intermediate settings', () => {
    const make = fn => Object.fromEntries(controls.map(({ key }, i) => [key, fn(i)]))
    const examples = [
      make(() => 0), make(() => 1), make(i => i % 2), make(i => 1 - i % 2),
      ...presets.map(p => p.controls), make(i => (i + 1) / (controls.length + 1)),
    ]
    for (const [i, values] of examples.entries()) {
      const size = [square, rectangle, hex][i % 3]
      const shape = { ...defaultDesignShape(), primary: id, controls: { [id]: values },
        seed: i % 2 ? 2147483647 : 0, depth: [1, 1, 0, 0.6][i % 4],
        softness: [0, 1, 0.5, 0][i % 4], borderMm: [0, 12, 0, 4.25][i % 4] }
      checked(shape, size, 4)
    }
    checked({ ...defaultDesignShape(), primary: id, depth: 1, borderMm: 0 }, { ...rectangle, widthMm: 600 }, 4)
    checked({ ...defaultDesignShape(), primary: id, depth: 1, softness: 0 }, { ...square, widthMm: 200 }, 2.5)
  })
}

for (const primary of ['pillow', 'terrace', 'coffer']) {
  test(primary + ' keeps complete motifs within each flush outline', () => {
    const { presets } = FAMILIES.find(f => f.id === primary)
    const small = { outline: 'square', widthMm: 200, heightMm: 200 }
    for (const size of [square, rectangle, hex, small, { ...small, outline: 'hexagon' }]) {
      const sd = outlineSignedDistance(size)
      for (const { name, controls } of [{ name: 'Default', controls: {} }, ...presets]) {
        const shape = { ...defaultDesignShape(), primary, controls: { [primary]: controls }, borderMm: 0 }
        const { nx, ny, cellMm, mask, data } = checked(shape, size, 2.5)
        const label = [name, size.outline, size.widthMm].join(' ')
        const peak = Math.max(...data)
        const at = (x, y) => data[Math.round((ny - 1) / 2 + y / cellMm) * nx + Math.round((nx - 1) / 2 + x / cellMm)]
        const quilt = controls.cushions > 0
        const pocket = primary === 'coffer'
        if (pocket) {
          if (name === 'Lantern' && size.widthMm === 200) assert.ok(at(0, 0) < peak * 0.1, label)
        } else if (quilt) {
          if (size === square) {
            for (const x of [-75, 75]) for (const y of [-75, 75]) assert.ok(at(x, y) > peak * 0.85, label)
          }
        } else {
          assert.ok(at(0, 0) > peak * 0.95, label)
          // A cushion still rises immediately inside the edge, with no flat frame.
          if (primary === 'pillow') assert.ok(at(0, size.heightMm / 2 - 5) > 0.1, label)
        }
        for (let k = 0; k < data.length; k++) {
          if (!mask[k]) continue
          const x = (k % nx - (nx - 1) / 2) * cellMm
          const y = (Math.floor(k / nx) - (ny - 1) / 2) * cellMm
          if (-sd(x, y) > cellMm) continue
          // No high cushion or terrace, or recessed pocket floor, crosses the seam.
          assert.ok(pocket ? data[k] > peak * 0.5 : data[k] < peak * (quilt ? 0.8 : 0.55), label)
        }
      }
    }
  })
}

test('a single Broad bend keeps its two turns centred on every flush outline', () => {
  const { controls } = FAMILIES.find(f => f.id === 'quarter').presets.find(p => p.name === 'Broad bend')
  const shape = { ...defaultDesignShape(), primary: 'quarter', controls: { quarter: controls }, borderMm: 0 }
  for (const size of [square, { ...rectangle, widthMm: 250 }, hex]) {
    const { data } = checked(shape, size, 3)
    for (let k = 0; k < data.length / 2; k++) close(data[k], data[data.length - 1 - k])
  }
})

test('flush Pillow on a 300 mm hexagon respects the seam feature width', () => {
  checked({ ...defaultDesignShape(), primary: 'pillow', depth: 1, softness: 0.5, borderMm: 0,
    controls: { pillow: { fullness: 0.5, plan: 0.5, cushions: 0.5, life: 0.5 } } }, { ...square, outline: 'hexagon' }, 4)
})

for (const primary of ['voronoi', 'quarter']) {
  test(primary + ' repeats across both axes, including the samples used for edge normals', () => {
    for (const size of [square, rectangle]) {
      const shape = { ...defaultDesignShape(), primary, borderMm: 0 }
      const hf = checked(shape, size, 2.5)
      const { nx, ny, data, continuation: { pad, data: ext } } = hf
      const at = (i, j) => ext[(j + pad) * (nx + 2 * pad) + i + pad]
      for (let j = 0; j < ny; j++) for (const i of [-1, 0, 1]) close(at(i, j), at(nx - 1 + i, j))
      for (let i = 0; i < nx; i++) for (const j of [-1, 0, 1]) close(at(i, j), at(i, ny - 1 + j))
      assert.ok(data.slice(0, nx).some(z => z > 1))
      assert.ok(data.some((z, k) => k % nx === 0 && z > 1))
      if (primary === 'quarter' && size === square) {
        for (let i = 0; i < nx; i++) close(at(i, 0), at(0, nx - 1 - i), 0.05)
      }
      const other = buildHeightfield({ ...shape, seed: 2 }, size)
      assert.ok(other.data.some((z, k) => Math.abs(z - data[k]) > 1))
    }
  })

  test(primary + ' continues across the slanted edges of a hexagon', () => {
    const hf = checked({ ...defaultDesignShape(), primary, borderMm: 0 }, hex, 2)
    const { nx, ny, cellMm, continuation: { pad, data } } = hf
    const sample = (x, y) => {
      const u = (nx - 1) / 2 + pad + x / cellMm, v = (ny - 1) / 2 + pad + y / cellMm
      const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j
      const line = row => (1 - a) * data[row * (nx + 2 * pad) + i] + a * data[row * (nx + 2 * pad) + i + 1]
      return (1 - b) * line(j) + b * line(j + 1)
    }
    const dx = Math.sqrt(3) * hex.widthMm / 2, dy = hex.widthMm / 2
    for (let y = 10; y < dy - 10; y += 2) {
      const x = (hex.widthMm - y) / Math.sqrt(3)
      close(sample(x, y), sample(x - dx, y - dy), 0.25)
      close(sample(x, -y), sample(x - dx, dy - y), 0.25)
    }
  })
}

test('flush solids retain the slab, raised rim and matching side vertices', () => {
  for (const size of [square, rectangle, hex]) {
    const hf = buildHeightfield({ ...defaultDesignShape(), primary: 'quarter', borderMm: 0 }, size)
    const g = buildTileGeometry(hf, size)
    const pos = g.getAttribute('position'), normal = g.getAttribute('normal')
    const face = new Set()
    let raised = 0
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i)
      const key = [pos.getX(i), pos.getY(i), z].join(',')
      if (normal.getZ(i) > 0) face.add(key)
      if (normal.getZ(i) === 0 && z > 0) {
        assert.ok(z >= 0.018 - 1e-7 && face.has(key))
        if (z > 0.019) raised++
      }
    }
    assert.ok(raised > 5)
    g.dispose()
  }
})

test('whole layouts agree with margins, finish counts and nominal area', () => {
  for (const size of [square, rectangle, hex]) {
    const { widthMm: w, heightMm: h } = tileBounds(size)
    const area = size.outline === 'hexagon' ? Math.sqrt(3) * h * h / 2 : w * h
    for (const W of [0, 199, w, 600, 941, 1210, 2400, 3567.8]) for (const H of [175, h, h + 1, 420, 610, 1600, 2476]) {
      for (const gap of [0, 3, 12.5, 40]) for (const mode of ['margin', 'fit']) {
        const fit = fitWall(size, W, H, gap, mode)
        const layout = layoutWall(size, W, H, fit.jointMm)
        const { cells } = layout
        assert.equal(fit.none, W < w || H < h)
        assert.equal(fit.tileCount, cells.length)
        assert.equal(layout.cols, fit.cols)
        assert.equal(layout.rows, fit.rows)
        close(fit.tiledAreaM2, cells.length * area / 1e6)
        const counts = countFinishes(assignFinishes({ ...defaultWall(), arrangement: 'checker' }, layout))
        assert.equal(counts.ivory + counts.rust + counts.dark, cells.length)
        if (mode === 'margin') assert.equal(fit.jointMm, gap)
        else assert.equal(cells.length, layoutWall(size, W, H, 0).cells.length)
        assert.ok(fit.jointMm >= 0 && fit.jointMm <= 40)
        for (const suggestion of fit.suggestedSizes) {
          const m = fitWall(suggestion, W, H, fit.jointMm).marginsMm
          close(m.left + m.right + m.top + m.bottom, 0)
        }
        if (fit.none) {
          assert.equal(fit.cols + fit.rows + fit.tileCount, 0)
          continue
        }
        const { left, right, top, bottom } = fit.marginsMm
        assert.ok(left >= 0 && top >= 0)
        close(left, right)
        close(bottom, top)
        close(Math.min(...cells.map(c => c.x - w / 2)), left)
        close(Math.max(...cells.map(c => c.x + w / 2)), W - right)
        close(Math.min(...cells.map(c => c.y - h / 2)), bottom)
        close(Math.max(...cells.map(c => c.y + h / 2)), H - top)
      }
    }
  }
})

test('short hex columns are stepped and plain wall cannot be painted', () => {
  const l = layoutWall(hex, 1100, 510, 10)
  assert.equal(l.cells.length, 6)
  assert.deepEqual(l.cells.filter(c => c.row === 1).map(c => c.col), [0, 2])
  assert.equal(cellAtPoint(l, hex, 0, 250), null)
  const grid = layoutWall(square, 640, 320, 20)
  assert.equal(cellAtPoint(grid, square, 320, 160), null)
  assert.equal(cellAtPoint(grid, square, 2, 60), null)
})

test('standalone field counts also respect small walls and staggered rows', () => {
  for (const shape of ['square', 'plank', 'hexagon']) for (const w of [120, 399.9, 600, 800, 1700]) {
    const d = { shape, layout: 'turned', gap: 3 }
    const [cols, rows] = maxField(d, w, 1400)
    const [width, height] = fieldSize(d, cols, rows)
    assert.ok(width <= w && height <= 1400)
  }
})

test('the outline code the controls use brings no three.js with it', async () => {
  const { readFileSync } = await import('node:fs')
  const seen = new Set()
  const walk = file => {
    if (seen.has(file.href)) return
    seen.add(file.href)
    const source = readFileSync(file, 'utf8')
    for (const [, type, from] of source.matchAll(/^(?:import|export)( type)?[^\n]* from '([^']+)'/gm)) {
      if (type) continue
      assert.notEqual(from, 'three', file.href)
      if (from.startsWith('./') || from.startsWith('../')) {
        walk(new URL(/\.[a-z]+$/.test(from) ? from : from + '.ts', file))
      }
    }
  }
  for (const file of ['./outline.ts', './heightfield.ts', './layout.ts', './steps.ts', './mouldCheck.ts', './share.ts', './copy.ts']) {
    walk(new URL(file, import.meta.url))
  }
  const [solid, outline] = await Promise.all([import('./geometry.ts'), import('./outline.ts')])
  for (const name of Object.keys(outline)) assert.equal(solid[name], outline[name], name)
})
