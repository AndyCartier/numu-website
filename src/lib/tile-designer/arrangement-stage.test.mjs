// node --test src/lib/tile-designer/arrangement-stage.test.mjs
// Ages per tile stay inside their finish, run light to dark along a drift, and White never meets Brown there.
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
registerHooks({ resolve(spec, ctx, next) { if (spec.startsWith('.') && !/\.[cm]?[jt]s$/.test(spec)) { try { return next(`${spec}.ts`, ctx) } catch { /* fall through */ } } return next(spec, ctx) } })
const { assignFinishes, defaultWall, finishStages, FINISH_ORDER } = await import('./arrangement.ts')
const { layoutWall } = await import('./layout.ts')
const { defaultDesignShape } = await import('./families.ts')
void defaultDesignShape
const sizes = [{ outline: 'square', widthMm: 300, heightMm: 300 }, { outline: 'hexagon', widthMm: 300, heightMm: 300 }]
const walls = []
for (const arrangement of ['single', 'checker', 'scatter', 'drift']) for (const driftDirection of ['horizontal', 'vertical', 'diagonal']) for (const shuffleSeed of [1, 2, 9, 44]) walls.push({ ...defaultWall(), arrangement, driftDirection, shuffleSeed, finish: 'rust' })
test('the age never leaves its finish and is repeatable', () => {
  for (const size of sizes) for (const w of walls) {
    const l = layoutWall(size, 4200, 2700, 3), m = assignFinishes(w, l), s = finishStages(w, l, m)
    assert.deepEqual(s, finishStages(w, l, m))
    for (const k in m) { const own = FINISH_ORDER.indexOf(m[k]); assert.ok(own === 0 ? s[k] >= 0 && s[k] <= .48 : Math.abs(s[k] - own) <= .4801, `${w.arrangement} ${k} ${s[k]}`) }
  }
})
test('drift: White is never beside Brown, and the age rises along it', () => {
  let bad = 0, seen = 0
  for (const w of walls.filter(w => w.arrangement === 'drift')) for (const W of [3000, 4200, 6000]) {
    const l = layoutWall(sizes[0], W, 2700, 3), m = assignFinishes(w, l), s = finishStages(w, l, m)
    for (const c of l.cells) for (const [a, b] of [[1, 0], [0, 1]]) { const p = m[`${c.col},${c.row}`], q = m[`${c.col + a},${c.row + b}`]; if (!q) continue; seen++; if ((p === 'ivory' && q === 'dark') || (p === 'dark' && q === 'ivory')) bad++ }
    if (w.driftDirection === 'horizontal') { const half = f => { const v = l.cells.filter(f).map(c => s[`${c.col},${c.row}`]); return v.reduce((x, y) => x + y, 0) / v.length }; assert.ok(half(c => c.x < W / 3) + .8 < half(c => c.x > W * 2 / 3)) }
  }
  assert.equal(bad, 0, `${bad} of ${seen}`)
})
