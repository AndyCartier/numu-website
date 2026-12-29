import { test } from 'node:test'
import assert from 'node:assert/strict'
import { adjustWarmth, OVERHEAD, photoLight } from './photoLight.ts'
import { measuredWall } from './photoScale.ts'
import { rectifiedAspect } from '../../components/tile-designer/photo/homography.ts'

const n = 64
function wall(sample, cast = [1, 1, 1]) {
  const values = Float32Array.from({ length: n * n }, (_, i) =>
    sample((i % n + 0.5) / n, (Math.floor(i / n) + 0.5) / n))
  const [r, g, b] = cast.map(c => values.map(v => v * c))
  return { n, r, g, b, lum: values.map((_, i) => 0.2126 * r[i] + 0.7152 * g[i] + 0.0722 * b[i]) }
}

test('even walls, missing exposure, isolated objects and conflicting gradients use soft overhead light', () => {
  for (const sample of [
    () => 0, () => 1, () => 0.55, x => 0.6 + x * 0.018,
    (x, y) => x > 0.4 && x < 0.95 && y > 0.48 ? 0.16 : 0.7,
    (x, y) => 0.5 + (x - 0.5) * (y < 0.5 ? 0.45 : -0.45),
    x => x > 0.65 ? 0.7 : 0.4,
  ]) {
    const estimate = photoLight(wall(sample), 1)
    assert.equal(estimate.confident, false)
    assert.deepEqual(estimate.light, OVERHEAD)
    assert.ok(estimate.colour.every(Number.isFinite))
  }
  assert.equal(OVERHEAD.azimuthDeg, 90)
  assert.ok(OVERHEAD.ambient > OVERHEAD.intensity)
})

test('the brighter side of a rectified wall sets the key, accounting for width and height', () => {
  for (const [sample, angle, aspect] of [
    [x => 0.4 + 0.3 * x, 0, 1],
    [x => 0.8 - 0.25 * x, 180, 1],
    [(_, y) => 0.7 - 0.24 * y, 90, 1],
    [(_, y) => 0.3 + 0.4 * y, 270, 1],
    [(x, y) => 0.5 + 0.28 * x - 0.14 * y, 45, 2],
  ]) {
    const estimate = photoLight(wall(sample), aspect)
    assert.equal(estimate.confident, true)
    assert.ok(Math.abs(estimate.light.azimuthDeg - angle) < 0.1)
  }
})

test('stronger gradients increase key strength and reduce fill', () => {
  const weak = photoLight(wall(x => 0.5 + 0.08 * x), 1)
  const strong = photoLight(wall(x => 0.4 + 0.5 * x), 1)
  assert.ok(strong.light.intensity > weak.light.intensity)
  assert.ok(strong.light.ambient < weak.light.ambient)
  assert.ok(strong.light.elevationDeg < weak.light.elevationDeg)
})

test('common warm and cool casts survive while a green wall cannot turn the light green', () => {
  for (const [cast, sign] of [[[1.1, 1, 0.8], 1], [[0.8, 1, 1.15], -1], [[0.3, 1, 0.4], 0]]) {
    const { colour } = photoLight(wall(() => 0.55, cast), 1)
    assert.equal(Math.sign(colour[0] - colour[2]), sign)
    if (!sign) assert.deepEqual(colour, [1, 1, 1])
  }
})

test('warmth changes only the cast and the middle restores the photo exactly', () => {
  const light = [0.7, 0.6, 0.5]
  const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b
  assert.deepEqual(adjustWarmth(light, 0), light)
  for (const direction of [-1, 1]) {
    const result = adjustWarmth(light, direction)
    assert.ok(Math.abs(lum(result) - lum(light)) < 1e-10)
    assert.equal(Math.sign(result[0] - light[0]), direction)
    assert.equal(Math.sign(result[2] - light[2]), -direction)
  }
})

test('one known side sets the wall scale to the millimetre in perspective', () => {
  // A 4 by 2 metre wall rotated 30 degrees around its vertical axis.
  const quad = [[-2, -1], [2, -1], [2, 1], [-2, 1]].map(([x, y]) =>
    [600 + 800 * x * Math.cos(Math.PI / 6) / (5 + x / 2), 450 + 800 * y / (5 + x / 2)])
  const ratio = rectifiedAspect(quad, 1200, 900, 800)
  assert.deepEqual(measuredWall('width', 4018, ratio), { width: 4018, height: 2009 })
  assert.deepEqual(measuredWall('height', 2009, ratio), { width: 4018, height: 2009 })
  for (const bad of [0, -1, 1.2, 499, 12001, Infinity, NaN]) assert.equal(measuredWall('width', bad, 1), null)
  assert.equal(measuredWall('height', 5000, 3), null)
  assert.equal(measuredWall('width', 2500, NaN), null)
})
