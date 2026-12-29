// node --test src/lib/tile-designer/jpegInfo.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { addImageInfo, addImageInfoToUrl, IMAGE_COPYRIGHT, IMAGE_DESCRIPTION } from './jpegInfo.ts'

const jfif = [0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xdb]
const jpeg = Uint8Array.from([...jfif, ...Array.from({ length: 80 }, (_, i) => i)])

test('the copyright text goes in after the header and the picture is unchanged', () => {
  const out = addImageInfo(jpeg)
  const text = Buffer.from(out).toString('latin1')
  assert.ok(text.includes(IMAGE_COPYRIGHT) && text.includes(IMAGE_DESCRIPTION))
  assert.deepEqual([...out.subarray(0, 20)], [...jpeg.subarray(0, 20)])
  assert.deepEqual([...out.subarray(-82)], [...jpeg.subarray(-82)])
  assert.equal(addImageInfo(out), out)
})
test('a data URL gives the same bytes; other files are left alone', () => {
  const head = 'data:image/jpeg;base64,'
  const url = addImageInfoToUrl(head + Buffer.from(jpeg).toString('base64'))
  assert.deepEqual([...Buffer.from(url.slice(head.length), 'base64')], [...addImageInfo(jpeg)])
  assert.equal(addImageInfoToUrl('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA')
})
