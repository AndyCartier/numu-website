// node --test src/lib/tile-designer/imageHeader.test.mjs
// The header reader the photo wall uses to decode large photos at their working size. The files here are built
// byte by byte: a JPEG or PNG header is all the reader looks at.
import test from 'node:test'
import assert from 'node:assert/strict'

const H = await import('./imageHeader.ts')

const reader = (buf) => {
  const reads = []
  const read = async (o, n) => { reads.push(n); return buf.subarray(o, Math.min(buf.length, o + n)) }
  return { read, reads }
}
const be16 = (v) => [(v >> 8) & 255, v & 255]
const seg = (marker, body) => [0xff, marker, ...be16(body.length + 2), ...body]

function tiff(orientation, le) {
  const w16 = (v) => (le ? [v & 255, v >> 8] : be16(v))
  const w32 = (v) => (le ? [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24] : [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255])
  const entries = [
    [...w16(0x010f), ...w16(2), ...w32(4), 0x4e, 0x55, 0x4d, 0],
    ...(orientation ? [[...w16(0x0112), ...w16(3), ...w32(1), ...w16(orientation), 0, 0]] : []),
  ]
  return [...(le ? [0x49, 0x49] : [0x4d, 0x4d]), ...w16(42), ...w32(8), ...w16(entries.length), ...entries.flat(), ...w32(0)]
}

function jpeg({ w = 8000, h = 6000, orientation = 0, le = false, padApp = 0, sof = 0xc0, end = true } = {}) {
  const parts = [0xff, 0xd8, ...seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0])]
  if (orientation !== null) parts.push(...seg(0xe1, [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff(orientation, le)]))
  // A large ICC or XMP block before the frame header, as phones write.
  for (let left = padApp; left > 0; left -= 60000) parts.push(...seg(0xe2, new Array(Math.min(60000, left)).fill(7)))
  parts.push(...seg(sof, [8, ...be16(h), ...be16(w), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]))
  parts.push(...seg(0xda, [3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0]))
  // Scan data: 0xFF is always stuffed with 0x00.
  for (let k = 0; k < 3000; k++) parts.push(k % 7 === 0 ? 0xff : k & 255, ...(k % 7 === 0 ? [0] : []))
  if (end) parts.push(0xff, 0xd9)
  return new Uint8Array(parts)
}

function png({ w = 4000, h = 3000, exif = 0 } = {}) {
  const chunk = (type, data) => [...[data.length >>> 24, (data.length >> 16) & 255, (data.length >> 8) & 255, data.length & 255], ...[...type].map(c => c.charCodeAt(0)), ...data, 0, 0, 0, 0]
  const u32 = (v) => [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255]
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]),
    ...chunk('tEXt', [...'Software'].map(c => c.charCodeAt(0))),
    ...(exif ? chunk('eXIf', tiff(exif, false)) : []),
    ...chunk('IDAT', [1, 2, 3, 4]),
    ...chunk('IEND', []),
  ])
}

for (let o = 1; o <= 8; o++) for (const le of [false, true]) {
  test(`JPEG orientation ${o} (${le ? 'Intel' : 'Motorola'} order) reads size and turn`, async () => {
    const b = jpeg({ orientation: o, le })
    const { read } = reader(b)
    const hd = await H.readImageHeader(read, b.length)
    assert.deepEqual(hd, { format: 'jpeg', width: 8000, height: 6000, orientation: o })
    const r = H.boundedResize(hd, 1600)
    if (o >= 5) assert.deepEqual([r.resizeWidth, r.resizeHeight], [1200, 1600])
    else assert.deepEqual([r.resizeWidth, r.resizeHeight], [1600, 1200])
  })
}

test('JPEG without EXIF, or without an orientation tag, is upright', async () => {
  for (const orientation of [null, 0]) {
    const b = jpeg({ orientation })
    assert.equal((await H.readImageHeader(reader(b).read, b.length)).orientation, 1)
  }
})

test('JPEG frame header after large app segments is found with small reads', async () => {
  const b = jpeg({ orientation: 6, padApp: 400000, sof: 0xc2 })
  const { read, reads } = reader(b)
  const hd = await H.readImageHeader(read, b.length)
  assert.deepEqual(hd, { format: 'jpeg', width: 8000, height: 6000, orientation: 6 })
  assert.ok(Math.max(...reads) <= 65535, `largest read ${Math.max(...reads)}`)
  assert.ok(reads.reduce((a, n) => a + n, 0) < 70000, 'only headers and the EXIF block are read')
})

test('the resize keeps the canvas rounding and never upscales', () => {
  const hd = { format: 'jpeg', width: 4033, height: 3025, orientation: 1 }
  const r = H.boundedResize(hd, 1600)
  const s = 1600 / 4033
  assert.deepEqual([r.resizeWidth, r.resizeHeight], [Math.round(4033 * s), Math.round(3025 * s)])
  assert.deepEqual(H.boundedResize({ ...hd, width: 1600, height: 900 }, 1600), {})
  assert.deepEqual(H.boundedResize({ ...hd, width: 1200, height: 900 }, 1600), {})
  assert.deepEqual(H.boundedResize(null, 1600), {})
})

test('PNG size from IHDR, turn from eXIf', async () => {
  const a = png()
  assert.deepEqual(await H.readImageHeader(reader(a).read, a.length), { format: 'png', width: 4000, height: 3000, orientation: 1 })
  const b = png({ exif: 8 })
  const hd = await H.readImageHeader(reader(b).read, b.length)
  assert.deepEqual(hd, { format: 'png', width: 4000, height: 3000, orientation: 8 })
  assert.deepEqual(H.orientedSize(hd), { width: 3000, height: 4000 })
})

test('other formats and damaged headers give no size', async () => {
  const webp = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')
  assert.equal(await H.readImageHeader(reader(webp).read, webp.length), null)
  const cut = jpeg().subarray(0, 30)
  assert.equal(await H.readImageHeader(reader(cut).read, cut.length), null)
  assert.equal(await H.readImageHeader(reader(new Uint8Array(0)).read, 0), null)
})

test('jpegComplete finds the end marker, also across a chunk boundary, and rejects a cut file', async () => {
  const b = jpeg({ orientation: 3 })
  assert.equal(await H.jpegComplete(reader(b).read, b.length), true)
  // The end marker split between two chunks.
  for (const chunk of [2, 3, 5, 64, 1000]) assert.equal(await H.jpegComplete(reader(b).read, b.length, chunk), true, `chunk ${chunk}`)
  const cut = jpeg({ end: false })
  assert.equal(await H.jpegComplete(reader(cut).read, cut.length), false)
  const half = b.subarray(0, 200)
  assert.equal(await H.jpegComplete(reader(half).read, half.length), false)
  // Not a JPEG: nothing to check.
  const p = png()
  assert.equal(await H.jpegComplete(reader(p).read, p.length), true)
})
