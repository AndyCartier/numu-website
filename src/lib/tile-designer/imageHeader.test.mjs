// node --test src/lib/tile-designer/imageHeader.test.mjs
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

const word = (n) => Buffer.from([...be16(n >>> 16), ...be16(n)])
const box = (name, ...parts) => {
  const body = Buffer.concat([Buffer.from(name), ...parts])
  return Buffer.concat([word(body.length + 4), body])
}
const brands = (major, compatible = '') => box('ftyp', Buffer.from(major), word(0), Buffer.from(compatible))
const heic = (w, h) => new File([
  brands('heic'), box('meta', word(0), box('iprp', box('ipco', box('ispe', word(0), word(w), word(h))))),
], 'photo.jpg')
const small = { width: 10, height: 10 }

test('photo signatures distinguish HEIF from AVIF and WebP', () => {
  for (const brand of ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1']) {
    assert.equal(H.photoFormat(brands(brand)), 'heif')
    assert.equal(H.photoFormat(brands('test', brand)), 'heif')
  }
  assert.equal(H.photoFormat(brands('mif1', 'avif')), 'avif')
  assert.equal(H.photoFormat(brands('avis', 'msf1')), 'avif')
  assert.equal(H.photoFormat(Buffer.from('RIFF0000WEBP')), 'webp')
  assert.equal(H.photoFormat(jpeg()), 'jpeg')
  assert.equal(H.photoFormat(png()), 'png')
})

test('HEIF and AVIF need complete top-level boxes before decoding', async () => {
  const data = box('mdat', word(42))
  for (const brand of ['heic', 'avif']) {
    const file = (tail) => new File([brands(brand), box('free'), tail], 'photo')
    let calls = 0
    const decode = async () => { calls++; return small }
    const huge = Buffer.concat([word(1), Buffer.from('mdat'), word(1), word(16)])
    for (const tail of [data.subarray(0, 8), data.subarray(0, -1), huge.subarray(0, 12), huge]) {
      await assert.rejects(H.openPhoto(file(tail), decode, decode),
        (error) => brand === 'heic' ? error instanceof H.HeifError : error.constructor === Error)
    }
    assert.equal(calls, 0)
    assert.equal(await H.openPhoto(file(data), decode, decode), small)
  }
})

test('extended and zero box lengths preserve the image size', async () => {
  for (const len of [1, 0]) {
    const wrap = (name, body) => Buffer.concat([word(len), Buffer.from(name),
      ...(len ? [word(0), word(16 + body.length)] : []), body])
    const size = wrap('ispe', Buffer.concat([word(0), word(640), word(480)]))
    const meta = wrap('meta', Buffer.concat([word(0), box('iprp', box('ipco', size))]))
    const file = new File([brands('heic'), meta], 'photo')
    const header = await H.readImageHeader(H.blobReader(file), file.size)
    assert.deepEqual(header, { format: 'heif', width: 640, height: 480, orientation: 1 })
    assert.equal(await H.openPhoto(file, async () => small, assert.fail), small)
  }
})

test('bytes a phone adds after the picture do not make it a cut-off file', async () => {
  const file = new File([heic(4000, 3000), Buffer.from('\x7f\x00\x00\x00MoreDataFromThePhone')], 'photo.heic')
  assert.equal(await H.openPhoto(file, async () => small, assert.fail), small)
})

test('only HEIF bytes with a failed browser decode use the worker', async () => {
  const file = heic(4000, 3000)
  assert.equal(file.type, '')
  const calls = []
  const fail = async () => { calls.push('browser'); throw new Error('decode') }
  const worker = async () => { calls.push('worker'); return small }
  assert.equal(await H.openPhoto(file, async () => small, worker), small)
  assert.deepEqual(calls, [])
  assert.equal(await H.openPhoto(file, fail, worker), small)
  assert.deepEqual(calls, ['browser', 'worker'])
  const odd = new File([file], 'photo.jpg', { type: 'application/octet-stream' })
  assert.equal(await H.openPhoto(odd, fail, worker), small)
  await assert.rejects(H.openPhoto(odd, fail, fail), H.HeifError)
  for (const bytes of [jpeg(), png(), brands('avif', 'mif1'), Buffer.from('RIFF0000WEBP'), Buffer.alloc(0)]) {
    calls.length = 0
    await assert.rejects(H.openPhoto(new File([bytes], 'a.heic', { type: 'image/heic' }), fail, worker))
    assert.deepEqual(calls, ['browser'])
  }
})

test('photo limits apply before each decoder and include the boundary', async () => {
  const never = async () => assert.fail()
  const fail = async () => { throw new Error('decode') }
  const ok = async () => small
  const large = H.PhotoTooLarge
  await assert.rejects(H.openPhoto({ size: 40 * 1024 * 1024 + 1 }, never, never), large)
  await assert.rejects(H.openPhoto(new File([png({ w: 10000, h: 6001 })], 'a.png'), never, never), large)
  const webp = Buffer.concat([Buffer.from('RIFF0000WEBPVP8X'), word(0), word(0), Buffer.from([255, 31, 0, 255, 31, 0])])
  await assert.rejects(H.openPhoto(new File([webp], 'a.webp'), never, never), large)
  await assert.rejects(H.openPhoto(heic(10000, 6001), never, never), large)
  assert.equal(await H.openPhoto(heic(10000, 6000), ok, never), small)
  await assert.rejects(H.openPhoto(heic(10000, 5001), fail, never), large)
  assert.equal(await H.openPhoto(heic(10000, 5000), fail, ok), small)
  await assert.rejects(H.openPhoto(new File([], 'a'), async () => ({ width: 10000, height: 6001 }), never), large)
})
