// node --test src/lib/tile-designer/captions.test.mjs
// Every studio caption (each family and preset, each finish, size, room and light, and close up) says it is a
// visualisation study, names where to shape one, and never uses a claim, proof or process word, or an em dash.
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

const { designCaption, CAPTION_BANNED } = await import('./captions.ts')
const { FAMILIES, defaultControls } = await import('./families.ts')
const { defaultWall } = await import('./arrangement.ts')
const { studyCode } = await import('./share.ts')

const SIZES = [
  { outline: 'square', widthMm: 300, heightMm: 300 },
  { outline: 'rectangle', widthMm: 600, heightMm: 300 },
  { outline: 'hexagon', widthMm: 400, heightMm: 400 },
]
const SCENES = [{ kind: 'closeUp' }]
for (const roomId of ['lobby', 'living', 'restaurant', 'bedroom', 'workplace', 'gallery'])
  for (const lightId of ['day', 'evening', 'night']) SCENES.push({ kind: 'room', roomId, roomName: roomId, lightId })

test('captions are labelled, plain and free of claims', () => {
  let n = 0
  for (const f of FAMILIES) for (const p of f.presets) for (const finish of ['ivory', 'rust', 'dark']) for (const size of SIZES) {
    const design = {
      v: 2,
      shape: { primary: f.id, secondary: null, blend: 0.5, blendMode: 'fade', controls: { [f.id]: { ...defaultControls(f.id), ...p.controls } }, depth: 0.6, softness: 0.35, seed: 1 },
      size, wall: { ...defaultWall(), finish },
    }
    const code = studyCode(design)
    for (const scene of SCENES) {
      const text = designCaption({ design, preset: p.name, scene, code })
      n++
      assert.match(text, new RegExp(`Visualisation study ${code}\\.`))
      assert.match(text, /numu\.bio\/design-your-tile/)
      assert.ok(!text.includes('\u2014'), `em dash in: ${text}`)
      for (const word of CAPTION_BANNED) assert.ok(!new RegExp(`\\b${word}`, 'i').test(text), `"${word}" in: ${text}`)
      assert.ok(text.length < 400, `too long: ${text}`)
    }
  }
  assert.equal(n, 24 * 3 * 3 * 19)
})
