// node --test src/lib/tile-designer/photoScale.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { photoSize, widthFromMark } from './photoScale.ts'
import { applyH, focalFromQuad, invert3, PHONE_FOCAL, rectifiedAspect, unitToQuad } from '../../components/tile-designer/photo/homography.ts'

const IMG = [1600, 1200], WALL = [4200, 2600], rad = (d) => (d * Math.PI) / 180
/** A pinhole photo of a 4.2 x 2.6 m wall, turned by yaw and pitch, 5 m away. x and y in mm from the wall's top left. */
function camera(yaw, pitch, focal = PHONE_FOCAL) {
  const f = focal * IMG[0], cy = Math.cos(rad(yaw)), sy = Math.sin(rad(yaw)), cp = Math.cos(rad(pitch)), sp = Math.sin(rad(pitch))
  return (x, y) => {
    const X = x - WALL[0] / 2, Y = y - WALL[1] / 2
    const x1 = X * cy, z1 = X * sy
    const y2 = Y * cp - z1 * sp, z2 = Y * sp + z1 * cp + 5000
    return [IMG[0] / 2 + (f * x1) / z2, IMG[1] / 2 + (f * y2) / z2]
  }
}
/** Tile width and height on the wall, in mm, for a 300 mm tile after the visitor marks a known length p to q. */
function tile(shoot, p, q) {
  const quad = [[0, 0], [WALL[0], 0], WALL, [0, WALL[1]]].map(([x, y]) => shoot(x, y))
  const aspect = rectifiedAspect(quad, ...IMG, focalFromQuad(quad, ...IMG) ?? PHONE_FOCAL * IMG[0])
  const toWall = invert3(unitToQuad(quad)), at = (m) => applyH(toWall, ...shoot(...m))
  const size = photoSize({ axis: 'width', mm: widthFromMark({ a: at(p), b: at(q), mm: Math.hypot(q[0] - p[0], q[1] - p[1]) }, aspect) }, aspect)
  // A 300 mm tile drawn on a wall believed to be size.width wide covers this much of the real wall.
  return [(300 * WALL[0]) / size.width, (300 * WALL[1]) / size.height]
}

const door = [[3100, 550], [3100, 2600]], shelf = [[600, 900], [1500, 900]], slope = [[500, 2300], [1900, 700]]
for (const yaw of [0, 20, 35, 50]) test(`one known length gives the tile size within 3% at ${yaw} degrees`, () => {
  let worst = 0
  for (const pitch of [0, 4]) for (const mark of [door, shelf, slope]) {
    for (const side of tile(camera(yaw, pitch), ...mark)) worst = Math.max(worst, Math.abs(side / 300 - 1))
  }
  console.log(`# ${yaw} degrees: worst error ${(100 * worst).toFixed(2)}%`)
  assert.ok(worst < 0.03)
})

test('a lens the page cannot read still gives the right size along the marked direction', () => {
  for (const yaw of [20, 35, 50]) {
    const along = tile(camera(yaw, 0, 0.9), ...shelf), up = tile(camera(yaw, 0, 0.9), ...door)
    console.log(`# ${yaw} degrees, longer lens: shelf ${along.map(Math.round)}, door ${up.map(Math.round)}`)
    assert.ok(Math.abs(along[0] / 300 - 1) < 0.03)
    assert.ok(Math.abs(up[1] / 300 - 1) < 0.03)
  }
})

test('no size from two ends in one place, off the wall, or without a length', () => {
  assert.equal(widthFromMark({ a: [0.5, 0.5], b: [0.505, 0.5], mm: 900 }, 1.5), null)
  assert.equal(widthFromMark({ a: [0.5, 0.5], b: [4, 0.5], mm: 900 }, 1.5), null)
  assert.equal(widthFromMark({ a: [0, 0], b: [1, 0], mm: 0 }, 1.5), null)
  assert.equal(widthFromMark({ a: [0, 0], b: [0, 1], mm: 2600 }, 1.5), 3900)
})
