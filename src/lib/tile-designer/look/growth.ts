import { ClampToEdgeWrapping, DataTexture, DataUtils, HalfFloatType, LinearFilter, RedFormat, Vector2, Vector4, type BufferGeometry } from 'three'

/**
 * A new finish spreading over the relief: when each point of the face is reached, and the shader's edge.
 * The close-up draws the old finish, then the new one over it with this mask (moments/finishGrowth.ts). Only the
 * spreading layer's own material carries this code; the finishes themselves are untouched.
 */

/** Edge irregularity and width, in the arrival field's own 0..1 time. */
const RAGGED = 0.2, SOFT = 0.22

/** Front position for a progress of 0..1: about to show at 0, everything covered, edge included, at 1. */
export const growthFront = (progress: number) => -RAGGED * 0.5 + progress * (1 + 1.5 * RAGGED + SOFT)

export const growthDeclare = `
  uniform sampler2D growMap;
  uniform vec4 growRect;
  uniform float growFront;
`
/** Before the surface is worked out: what the front has not reached yet costs nothing. */
export const growthEarly = `
  float growAt = texture2D(growMap, tilePoint.xy*growRect.zw + growRect.xy).r;
  if (growAt - ${RAGGED.toFixed(3)} > growFront) discard;
`
/** After the finish's colour: broad lobes, a finer fray, and flakes that turn a little before or after their skin. */
export const growthMask = `
  vec2 growP = tilePoint.xy*1000.;
  float growN = fieldAt(growP*.05 + 7.).r*.8 + fieldAt(growP*.16 + 41.).g*.7 + fieldAt(growP*.7 + 83.).b*.5
    + (chip.z-.5)*.9*chipVis*chip.y;
  growN = clamp(growN, -1., 1.)*${RAGGED.toFixed(3)};
  diffuseColor.a = smoothstep(0., 1., (growFront - growAt - growN)/${SOFT.toFixed(3)});
`

export type GrowthField = { map: DataTexture; rect: Vector4 }

const N = 96
const SEEDS = 8

/**
 * Arrival times over the tile's face, 0..1, from a few points in the relief's valleys. The front runs along a
 * groove several times faster than it climbs a crest. Needs the geometry's tileShade attribute (tileField.ts).
 */
export function growthField(geometry: BufferGeometry, seed: number): GrowthField {
  const pos = geometry.getAttribute('position'), nor = geometry.getAttribute('normal'), shade = geometry.getAttribute('tileShade')
  geometry.computeBoundingBox()
  const box = geometry.boundingBox!
  const size = new Vector2(box.max.x - box.min.x, box.max.y - box.min.y)
  const step = Math.max(size.x, size.y) / (N - 1)
  const nx = Math.ceil(size.x / step) + 1, ny = Math.ceil(size.y / step) + 1, count = nx * ny
  const hollow = new Float32Array(count), hits = new Uint16Array(count)
  for (let i = 0; i < pos.count; i++) {
    if (nor.getZ(i) <= 0.05) continue
    const k = Math.round((pos.getY(i) - box.min.y) / step) * nx + Math.round((pos.getX(i) - box.min.x) / step)
    hollow[k] += shade ? shade.getZ(i) : 0
    hits[k]++
  }
  const inside: number[] = []
  for (let k = 0; k < count; k++) if (hits[k]) { hollow[k] /= hits[k]; inside.push(k) }

  // Where the mesh is coarser than this grid, a cell takes its neighbours' mean.
  for (let pass = 0; pass < 4; pass++) {
    const had = hits.slice()
    for (let k = 0; k < count; k++) {
      if (had[k]) continue
      let sum = 0, n = 0
      const x = k % nx
      for (const m of [x ? k - 1 : -1, x < nx - 1 ? k + 1 : -1, k - nx, k + nx]) if (m >= 0 && m < count && had[m]) { sum += hollow[m]; n++ }
      if (n) { hollow[k] = sum / n; hits[k] = 1 }
    }
  }

  // Starting points: well apart, in the deepest quarter of the face, each with its own small delay.
  let state = (Math.imul(seed + 1, 2654435761) ^ 0x5bd1e995) >>> 0
  const random = () => {
    state ^= state << 13; state >>>= 0; state ^= state >>> 17; state ^= state << 5; state >>>= 0
    return state / 4294967296
  }
  const margin = N * 0.08
  const open = inside.filter(k => { const x = k % nx, y = (k - x) / nx; return x > margin && x < nx - margin && y > margin && y < ny - margin })
  const deep = (open.length ? open : inside).sort((a, b) => hollow[b] - hollow[a])
  deep.length = Math.ceil(deep.length / 4)
  const seeds: number[] = [deep[Math.floor(random() * deep.length)]]
  while (seeds.length < SEEDS) {
    let best = deep[0], far = -1
    for (const k of deep) {
      const x = k % nx, y = (k - x) / nx
      let near = Infinity
      for (const s of seeds) near = Math.min(near, Math.hypot(x - (s % nx), y - Math.floor(s / nx)))
      near *= 0.75 + 0.25 * random()
      if (near > far) { far = near; best = k }
    }
    seeds.push(best)
  }

  // Shortest travel time from the starting points (Dijkstra over the grid, with a binary heap).
  const time = new Float64Array(count).fill(Infinity)
  const heap: [number, number][] = []
  const push = (t: number, k: number) => {
    let i = heap.push([t, k]) - 1
    while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= t) break; heap[i] = heap[p]; i = p }
    heap[i] = [t, k]
  }
  const pop = () => {
    const top = heap[0], last = heap.pop()!
    if (heap.length) {
      let i = 0
      for (;;) {
        let c = 2 * i + 1
        if (c >= heap.length) break
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++
        if (heap[c][0] >= last[0]) break
        heap[i] = heap[c]; i = c
      }
      heap[i] = last
    }
    return top
  }
  const slow = hollow.map(c => Math.exp(-1.5 * Math.max(-1, Math.min(1, c))))
  for (const s of seeds) { time[s] = random() * N * 0.05; push(time[s], s) }
  while (heap.length) {
    const [t, k] = pop()
    if (t > time[k]) continue
    const x = k % nx, y = (k - x) / nx
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || x + dx < 0 || x + dx >= nx || y + dy < 0 || y + dy >= ny) continue
      const m = k + dy * nx + dx
      const next = t + (dx && dy ? Math.SQRT2 : 1) * (slow[k] + slow[m]) / 2
      if (next < time[m]) { time[m] = next; push(next, m) }
    }
  }

  // Partly evened out by area, so the last corners do not hold the whole thing up.
  const order = Array.from(time.keys()).sort((a, b) => time[a] - time[b])
  const longest = time[order[count - 1]] || 1
  const arrive = new Float32Array(count)
  order.forEach((k, i) => { arrive[k] = (time[k] / longest) * 0.45 + (i / count) * 0.55 })
  const data = new Uint16Array(count)
  for (let k = 0; k < count; k++) data[k] = DataUtils.toHalfFloat(arrive[k])
  const map = new DataTexture(data, nx, ny, RedFormat, HalfFloatType)
  map.wrapS = map.wrapT = ClampToEdgeWrapping
  map.magFilter = map.minFilter = LinearFilter
  map.unpackAlignment = 2
  map.needsUpdate = true
  const sx = 1 / (step * nx), sy = 1 / (step * ny)
  return { map, rect: new Vector4(0.5 / nx - box.min.x * sx, 0.5 / ny - box.min.y * sy, sx, sy) }
}
