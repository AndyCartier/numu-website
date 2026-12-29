// node --test src/lib/tile-designer/handset.test.mjs
// Hand-set tiles are keyed from the middle of the wall (layout.ts handMap). These tests load the TypeScript
// modules directly: Node strips the types, and the hook below adds the ".ts" that the imports leave out.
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

const L = await import('./layout.ts')
const A = await import('./arrangement.ts')
const S = await import('./share.ts')

const SQUARE = { outline: 'square', widthMm: 300, heightMm: 300 }
const RECT = { outline: 'rectangle', widthMm: 600, heightMm: 200 }
const HEX = { outline: 'hexagon', widthMm: 250, heightMm: 250 }
const at = (layout, key) => layout.cells.find(c => `${c.col},${c.row}` === key)
const near = (a, b) => Math.abs(a - b) < 1e-6

/** Mm step from the anchor to every hand key that lands on this wall. */
function steps(layout, keys) {
  const hand = L.handMap(layout)
  const out = {}
  for (const k of keys) {
    const c = at(layout, hand.cellKey(k))
    if (c) out[k] = [c.x - hand.anchor.x, c.y - hand.anchor.y]
  }
  return out
}

function hexWalls() {
  // Search for two walls whose anchors sit in columns of different raised state (one low, one raised).
  let low = null, high = null
  for (let w = 2100; w <= 4000 && !(low && high); w += 37) {
    const lay = L.layoutWall(HEX, w, 1700, 3)
    const a = L.wallAnchor(lay)
    const raisedHere = ((a.col % 2) + 2) % 2 === lay.raised
    if (raisedHere && !high) high = lay
    if (!raisedHere && !low) low = lay
  }
  return { low, high }
}

test('the anchor is the nearest whole tile to the middle, including when a joint crosses the middle', () => {
  for (const size of [SQUARE, RECT, HEX]) for (const [w, h] of [[2400, 1600], [3100, 2650], [1800, 2900], [5200, 1400]]) {
    const lay = L.layoutWall(size, w, h, 3)
    const a = L.wallAnchor(lay)
    const dist = c => Math.hypot(c.x - w / 2, c.y - h / 2)
    assert.ok(lay.cells.every(c => dist(c) >= dist(a) - 1e-6))
    assert.deepEqual(L.cellAtPoint(lay, size, a.x, a.y), a, `${size.outline} ${w} x ${h}`)
  }
})

test('hand keys round-trip on squares, rectangles and hexagons, on and off the wall', () => {
  for (const size of [SQUARE, RECT, HEX]) for (const w of [2400, 2700, 3030, 1950]) {
    const lay = L.layoutWall(size, w, 1600, 3)
    const hand = L.handMap(lay)
    assert.equal(hand.handKey(hand.anchor.col, hand.anchor.row), '0,0')
    for (let col = -3; col < lay.cols + 3; col++) for (let row = -3; row < lay.rows + 3; row++) {
      const k = hand.handKey(col, row)
      assert.match(k, /^-?\d+,-?\d+$/)
      assert.equal(hand.cellKey(k), `${col},${row}`)
    }
  }
})

test('squares: a centre cluster stays centred on a narrower and a wider wall (even and odd column counts)', () => {
  const lobby = L.layoutWall(SQUARE, 3650, 2400, 3) // 12 columns: the middle is on a joint
  const room = L.layoutWall(SQUARE, 2150, 1600, 3) // 7 columns
  const wide = L.layoutWall(SQUARE, 5200, 3000, 3) // 17 columns
  assert.equal(lobby.cols % 2, 0)
  assert.equal(room.cols % 2, 1)
  const hand = L.handMap(lobby)
  const a = hand.anchor
  const keys = [[0, 0], [1, 0], [0, 1]].map(([dc, dr]) => hand.handKey(a.col + dc, a.row + dr))
  for (const lay of [lobby, room, wide]) {
    const s = steps(lay, keys)
    assert.equal(Object.keys(s).length, 3)
    assert.deepEqual(s['0,0'], [0, 0])
    assert.ok(near(s['1,0'][0], 303) && near(s['1,0'][1], 0))
    assert.ok(near(s['0,1'][0], 0) && near(s['0,1'][1], 303))
    // The cluster's first tile is within half a tile of the middle of each wall.
    const c = at(lay, L.handMap(lay).cellKey('0,0'))
    assert.ok(Math.abs(c.x - lay.wallWidthMm / 2) <= 303 / 2 + 1e-6)
    assert.ok(Math.abs(c.y - lay.wallHeightMm / 2) <= 303 / 2 + 1e-6)
  }
})

test('the bug that this fixes: the old "col,row" key drifts to the edge of a narrower wall, the hand key does not', () => {
  const lobby = L.layoutWall(SQUARE, 6000, 3000, 3)
  const narrow = L.layoutWall(SQUARE, 2100, 1600, 3)
  const a = L.wallAnchor(lobby)
  const wall = { ...A.defaultWall(), overrides: { [L.handMap(lobby).handKey(a.col, a.row)]: 'dark' } }
  const map = A.assignFinishes(wall, narrow)
  const dark = narrow.cells.filter(c => map[`${c.col},${c.row}`] === 'dark')
  assert.equal(dark.length, 1)
  assert.deepEqual(dark[0], L.wallAnchor(narrow))
  // The same tile by its lobby "col,row" would be off the narrow wall altogether.
  assert.equal(at(narrow, `${a.col},${a.row}`), undefined)
})

test('hexagons: the anchor can sit in a low or a raised column, and both cases occur', () => {
  const { low, high } = hexWalls()
  assert.ok(low && high, 'found walls of both kinds')
})

test('hexagons: a key means the same step in mm on every wall, so neighbours stay neighbours (odd dc included)', () => {
  const { low, high } = hexWalls()
  const keys = []
  for (let dc = -3; dc <= 3; dc++) for (let dr = -2; dr <= 2; dr++) keys.push(`${dc},${dr}`)
  const sLow = steps(low, keys)
  const sHigh = steps(high, keys)
  const pitch = 250 + 3
  for (const k of keys) {
    const [dc, dr] = k.split(',').map(Number)
    // Even-anchor convention: odd dc is half a row higher.
    const expected = [dc * pitch * Math.sqrt(3) / 2, (dr + (Math.abs(dc) % 2) / 2) * pitch]
    for (const s of [sLow, sHigh]) {
      assert.ok(s[k], `${k} on the wall`)
      assert.ok(near(s[k][0], expected[0]) && near(s[k][1], expected[1]), `${k}: ${s[k]} vs ${expected}`)
    }
  }
  // The six touching neighbours of the anchor are the same six keys on both walls.
  const six = keys.filter(k => near(Math.hypot(...sLow[k]), pitch))
  assert.deepEqual(six.sort(), ['-1,-1', '-1,0', '0,-1', '0,1', '1,-1', '1,0'])
  assert.deepEqual(keys.filter(k => near(Math.hypot(...sHigh[k]), pitch)).sort(), six)
})

test('hexagons: a cluster set around the anchor of one wall paints the same shape on the other', () => {
  const { low, high } = hexWalls()
  for (const [from, to] of [[low, high], [high, low]]) {
    const hand = L.handMap(from)
    const a = hand.anchor
    // The anchor, its upper-right neighbour and the one below that: from a low or a raised column.
    const upRight = from.cells.find(c => c.col === a.col + 1 && near(c.y - a.y, 253 / 2))
    const downRight = from.cells.find(c => c.col === a.col + 1 && near(c.y - a.y, -253 / 2))
    const overrides = {}
    for (const c of [a, upRight, downRight]) overrides[hand.handKey(c.col, c.row)] = 'rust'
    const map = A.assignFinishes({ ...A.defaultWall(), overrides }, to)
    const b = L.wallAnchor(to)
    const shape = to.cells.filter(c => map[`${c.col},${c.row}`] === 'rust').map(c => [Math.round(c.x - b.x), Math.round((c.y - b.y) * 2) / 2]).sort((p, q) => p[0] - q[0] || p[1] - q[1])
    assert.deepEqual(shape, [[0, 0], [219, -126.5], [219, 126.5]])
  }
})

test('tiles off a smaller wall are not shown and come back on a larger one', () => {
  const big = L.layoutWall(SQUARE, 6000, 3000, 3)
  const small = L.layoutWall(SQUARE, 1500, 1200, 3)
  const hand = L.handMap(big)
  const edge = big.cells.find(c => c.col === big.cols - 1 && c.row === 0)
  const overrides = { [hand.handKey(edge.col, edge.row)]: 'dark', '0,0': 'rust' }
  const onSmall = A.countFinishes(A.assignFinishes({ ...A.defaultWall(), overrides }, small))
  assert.equal(onSmall.dark, 0)
  assert.equal(onSmall.rust, 1)
  const onBig = A.countFinishes(A.assignFinishes({ ...A.defaultWall(), overrides }, big))
  assert.equal(onBig.dark, 1)
  assert.equal(onBig.rust, 1)
})

test('arrangement patterns are unchanged without hand-set tiles', () => {
  for (const size of [SQUARE, HEX]) for (const arrangement of ['single', 'checker', 'scatter', 'drift']) {
    const lay = L.layoutWall(size, 2400, 1600, 3)
    const wall = { ...A.defaultWall(), arrangement }
    const map = A.assignFinishes(wall, lay)
    assert.equal(Object.keys(map).length, lay.cells.length)
    for (const c of lay.cells) assert.ok(`${c.col},${c.row}` in map)
  }
})

const design = (size, overrides) => ({
  v: 2,
  shape: { primary: 'pillow', secondary: null, blend: 0.5, blendMode: 'fade', controls: {}, depth: 0.5, softness: 0.5, seed: 7 },
  size,
  wall: { ...A.defaultWall(), arrangement: 'scatter', overrides },
})

test('share links round-trip hand keys, negative offsets included', () => {
  for (const size of [SQUARE, HEX]) {
    const d = design(size, { '0,0': 'dark', '-1,0': 'rust', '1,-1': 'rust', '-3,2': 'dark' })
    const back = S.decodeDesign(S.encodeDesign(d))
    assert.equal(back.v, 3)
    assert.deepEqual(back.wall.overrides, d.wall.overrides)
    // Same tiles on the room wall after the trip.
    const room = L.layoutWall(size, 3300, 2700, 3)
    assert.deepEqual(A.assignFinishes(back.wall, room), A.assignFinishes(d.wall, room))
  }
})

/** A version 1 link, packed as the old encoder did. */
function v1Link(d, absOverrides) {
  const flat = []
  for (const [k, f] of Object.entries(absOverrides)) { const [c, r] = k.split(',').map(Number); flat.push(c, r, ['ivory', 'rust', 'dark'].indexOf(f)) }
  const packed = [1, 0, -1, 0.5, 0, 0.5, 0.5, 7, ['square', 'rectangle', 'hexagon'].indexOf(d.size.outline), d.size.widthMm / 50, d.size.heightMm / 50, 2, 0, 0, 1, 6, 3, 1, 0, 1, 3, [], flat]
  return Buffer.from(JSON.stringify(packed), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

test('version 1 keys retain their offsets from the original plain wall centre', () => {
  for (const size of [SQUARE, HEX]) {
    const abs = { '3,2': 'dark', '4,2': 'rust', '0,0': 'rust' }
    const back = S.decodeDesign(v1Link(design(size, {}), abs))
    assert.ok(back, 'decodes')
    assert.equal(back.v, 3)
    const plain = L.layoutWall(size, L.PLAIN_WALL_MM[0], L.PLAIN_WALL_MM[1], 3)
    const map = A.assignFinishes(back.wall, plain)
    if (size === SQUARE) {
      for (const [k, f] of Object.entries(abs)) assert.equal(map[k], f)
    } else {
      // The former left edge was a partial hexagon. Preserve the off-wall key.
      assert.deepEqual(back.wall.overrides, { '-3,-1': 'dark', '-2,-1': 'rust', '-6,-3': 'rust' })
      assert.equal(map['2,2'], 'dark')
      assert.equal(map['3,1'], 'rust')
      assert.equal(map[L.handMap(plain).cellKey('-6,-3')], undefined)
    }
    // And it encodes again as version 3.
    assert.deepEqual(S.decodeDesign(S.encodeDesign(back)).wall.overrides, back.wall.overrides)
  }
})

test('broken or unknown link versions never throw', () => {
  const good = S.encodeDesign(design(SQUARE, { '0,0': 'dark' }))
  const raw = JSON.parse(Buffer.from(good.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'))
  for (const v of [0, 5, '2', null]) {
    const bad = Buffer.from(JSON.stringify([v, ...raw.slice(1)])).toString('base64url')
    assert.equal(S.decodeDesign(bad), null)
  }
  assert.equal(S.sanitizeDesign({ ...design(SQUARE, {}), v: 4 }), null)
  assert.equal(S.decodeDesign('not a link'), null)
})

const F = await import('./families.ts')
const H = await import('./heightfield.ts')
const { checkMould } = await import('./mouldCheck.ts')

test('legacy links retain the original fields, joint cap, hand keys and relief', () => {
  const fixtures = [
    ['WzEsNSwzLDAuNCwxLDAuNiwwLjM1LDE3LDIsNSw1LDIsMCwwLDEsNiwzLDEsMCwxLDE1LFtbNSxbInNjYWxlIiwwLjZdXV0sWzMsMiwyLDAsMCwxXV0', { '-2,-1': 'dark', '-5,-4': 'rust' }],
    ['WzIsNSwzLDAuNCwxLDAuNiwwLjM1LDE3LDIsNSw1LDIsMCwwLDEsNiwzLDEsMCwxLDE1LFtbNSxbInNjYWxlIiwwLjZdXV0sWzMsMiwyLDAsMCwxXV0', { '3,2': 'dark', '0,0': 'rust' }],
  ]
  for (const [link, overrides] of fixtures) {
    const d = S.decodeDesign(link)
    assert.deepEqual(d, {
      v: 3, size: HEX,
      shape: { primary: 'arc', secondary: 'cell', blend: 0.4, blendMode: 'layer', controls: { arc: { scale: 0.6 } }, depth: 0.6, softness: 0.35, seed: 17, borderMm: 12 },
      wall: { arrangement: 'scatter', finish: 'ivory', checker: ['ivory', 'rust'], mix: { ivory: 6, rust: 3, dark: 1 }, driftDirection: 'horizontal', shuffleSeed: 1, jointMm: 10, overrides },
    })
    assert.ok(near(H.buildHeightfield(d.shape, d.size).data.reduce((sum, h) => sum + h, 0), 56985.36274421628))
  }
})

test('v3 preserves both new families, a fractional frame and a wide joint', () => {
  const controls = { voronoi: F.defaultControls('voronoi'), quarter: F.defaultControls('quarter') }
  const shape = { ...F.defaultDesignShape(), primary: 'voronoi', secondary: 'quarter', seed: 329, borderMm: 4.25, controls }
  delete shape.reliefVersion // Exercise the original v3 wire format.
  const d = { v: 3, shape, size: RECT, wall: { ...A.defaultWall(), jointMm: 37.5, overrides: { '-1,2': 'rust' } } }
  const link = S.encodeDesign(d)
  assert.deepEqual(S.decodeDesign(link), d)
  const packed = JSON.parse(Buffer.from(link, 'base64url'))
  assert.equal(packed[0], 3)
  for (const [value, border, gap, unit] of [[-5, 0, 0, 0], [99, 12, 40, 1]]) {
    packed[23] = packed[20] = packed[5] = packed[21][0][1][1] = value
    const back = S.decodeDesign(Buffer.from(JSON.stringify(packed)).toString('base64url'))
    assert.equal(back.shape.borderMm, border)
    assert.equal(back.wall.jointMm, gap)
    assert.equal(back.shape.depth, unit)
    assert.equal(back.shape.controls.voronoi.cellSize, unit)
  }
  assert.equal(S.decodeDesign(Buffer.from(JSON.stringify(packed.slice(0, 23))).toString('base64url')), null)
})

test('frame changes the relief and both new families pass the surface check', () => {
  assert.equal(F.defaultDesignShape().borderMm, 12)
  assert.equal(A.defaultWall().jointMm, 3)
  for (const primary of ['voronoi', 'quarter']) {
    const shape = { ...F.defaultDesignShape(), primary }
    const framed = H.buildHeightfield(shape, SQUARE)
    shape.borderMm = 0
    const open = H.buildHeightfield(shape, SQUARE)
    assert.ok(open.data.every(Number.isFinite) && open.data.some(h => h > 0))
    assert.ok(open.data.some((h, i) => h !== framed.data[i]))
    assert.equal(checkMould(open, shape, SQUARE).ok, true)
    assert.equal(H.resolvedParams(shape, SQUARE).flatBorderMm, 0)
  }
})

test('whole tiles use internal joints, symmetric margins and exact suggestions', () => {
  const grid = L.fitWall(RECT, 1250, 450, 10)
  assert.deepEqual(grid.marginsMm, { left: 20, right: 20, top: 20, bottom: 20 })
  assert.equal(grid.tileCount, 4)
  assert.equal(grid.tiledAreaM2, 0.48)
  const fit = L.fitWall(SQUARE, 940, 620, 35, 'fit')
  assert.equal(fit.jointMm, 20)
  assert.equal(fit.tileCount, 6)
  assert.equal(fit.marginsMm.top, 0)
  assert.ok(fit.suggestedSizes.some(s => s.widthMm === 300))
  assert.equal(L.fitWall(SQUARE, 700, 700, 70).jointMm, 40)
  const empty = L.fitWall(SQUARE, 200, 400, 0)
  assert.equal(empty.none, true)
  assert.equal(empty.tileCount, 0)
  assert.deepEqual(empty.suggestedSizes, [{ outline: 'square', widthMm: 200, heightMm: 200 }])
})
