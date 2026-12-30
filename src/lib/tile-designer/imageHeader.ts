/** Reads `length` bytes from `offset` (fewer at the end of the file). */
export type Reader = (offset: number, length: number) => Promise<Uint8Array>

export type ImageHeader = {
  format: 'jpeg' | 'png' | 'webp' | 'heif' | 'avif'
  /** Stored size, before the EXIF turn. */
  width: number
  height: number
  /** EXIF orientation, 1 to 8 (1 when absent or unreadable). */
  orientation: number
}

export type ResizeOptions = { resizeWidth?: number; resizeHeight?: number; resizeQuality?: 'pixelated' | 'low' | 'medium' | 'high' }

/** A reader over a Blob or File: each call reads only the bytes asked for. */
export const blobReader = (blob: Blob): Reader => async (offset, length) => new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer())

const MAX_STEPS = 64
const u16 = (b: Uint8Array, i: number, le = false) => (le ? b[i] | (b[i + 1] << 8) : (b[i] << 8) | b[i + 1])
const u32 = (b: Uint8Array, i: number, le = false) => (le ? (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)) + b[i + 3] * 2 ** 24 : b[i] * 2 ** 24 + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]))

/** Orientation from a TIFF block (the body of a JPEG Exif segment or a PNG eXIf chunk), 1 when absent. */
export function tiffOrientation(t: Uint8Array): number {
  if (t.length < 8) return 1
  const le = t[0] === 0x49 && t[1] === 0x49
  if (!le && !(t[0] === 0x4d && t[1] === 0x4d)) return 1
  if (u16(t, 2, le) !== 42) return 1
  const ifd = u32(t, 4, le)
  if (ifd + 2 > t.length) return 1
  const n = u16(t, ifd, le)
  for (let k = 0; k < n; k++) {
    const e = ifd + 2 + k * 12
    if (e + 12 > t.length) break
    if (u16(t, e, le) !== 0x0112) continue
    // SHORT, count 1: the value sits in the first two bytes of the value field.
    const v = u16(t, e + 8, le)
    return v >= 1 && v <= 8 ? v : 1
  }
  return 1
}

const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])

async function jpegHeader(read: Reader, size: number): Promise<ImageHeader | null> {
  let i = 2, orientation = 1, exifSeen = false
  for (let step = 0; step < MAX_STEPS && i + 4 <= size; step++) {
    const h = await read(i, 4)
    if (h.length < 4 || h[0] !== 0xff) return null
    const m = h[1]
    if (m === 0xff) { i++; continue }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue }
    if (m === 0xda || m === 0xd9) return null
    const len = u16(h, 2)
    if (len < 2) return null
    if (SOF.has(m)) {
      const s = await read(i + 4, 5)
      if (s.length < 5) return null
      const height = u16(s, 1), width = u16(s, 3)
      return width && height ? { format: 'jpeg', width, height, orientation } : null
    }
    // The first Exif segment carries the turn, as browsers read it.
    if (m === 0xe1 && !exifSeen && len >= 16) {
      const body = await read(i + 4, len - 2)
      if (body.length >= 14 && body[0] === 0x45 && body[1] === 0x78 && body[2] === 0x69 && body[3] === 0x66 && body[4] === 0 && body[5] === 0) {
        exifSeen = true
        orientation = tiffOrientation(body.subarray(6))
      }
    }
    i += 2 + len
  }
  return null
}

async function pngHeader(read: Reader, size: number): Promise<ImageHeader | null> {
  const ihdr = await read(8, 25)
  if (ihdr.length < 16 || String.fromCharCode(ihdr[4], ihdr[5], ihdr[6], ihdr[7]) !== 'IHDR') return null
  const width = u32(ihdr, 8), height = u32(ihdr, 12)
  if (!width || !height) return null
  // An eXIf chunk before the image data can turn a PNG as well.
  let orientation = 1
  let i = 8 + 8 + u32(ihdr, 0) + 4
  for (let step = 0; step < MAX_STEPS && i + 8 <= size; step++) {
    const c = await read(i, 8)
    if (c.length < 8) break
    const len = u32(c, 0), type = String.fromCharCode(c[4], c[5], c[6], c[7])
    if (type === 'IDAT' || type === 'IEND') break
    if (type === 'eXIf' && len <= 65536) { orientation = tiffOrientation(await read(i + 8, len)); break }
    i += 12 + len
  }
  return { format: 'png', width, height, orientation }
}

export const PHOTO_MAX = { bytes: 40 * 1024 * 1024, browser: 60_000_000, worker: 50_000_000 }
export class PhotoTooLarge extends Error {}
export class HeifError extends Error {}

type Format = ImageHeader['format']
const tag = (b: Uint8Array, i: number) => String.fromCharCode(...b.subarray(i, i + 4))

function boxLength(b: Uint8Array, remaining: number) {
  const len = u32(b, 0)
  if (len === 1) return b.length < 16 ? 0 : u32(b, 8) * 2 ** 32 + u32(b, 12)
  return len || remaining
}

export function photoFormat(b: Uint8Array): Format | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
  if (tag(b, 0) === '\x89PNG' && tag(b, 4) === '\r\n\x1a\n') return 'png'
  if (tag(b, 0) === 'RIFF' && tag(b, 8) === 'WEBP') return 'webp'
  if (tag(b, 4) !== 'ftyp') return null
  let heif = false
  // AVIF can also list mif1. The second word is a version, not a brand.
  const start = u32(b, 0) === 1 ? 16 : 8
  const end = Math.min(b.length, boxLength(b, b.length))
  for (let i = start; i + 4 <= end; i += 4) {
    if (i === start + 4) continue
    const brand = tag(b, i)
    if (brand === 'avif' || brand === 'avis') return 'avif'
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) heif = true
  }
  return heif ? 'heif' : null
}

function webpHeader(b: Uint8Array): ImageHeader | null {
  const format = 'webp', orientation = 1
  const kind = tag(b, 12)
  if (kind === 'VP8L' && b.length >= 25) {
    const bits = u32(b, 21, true)
    return { format, orientation, width: 1 + (bits & 16383), height: 1 + ((bits >>> 14) & 16383) }
  }
  if (b.length < 30) return null
  if (kind === 'VP8 ') return { format, orientation, width: u16(b, 26, true) & 16383, height: u16(b, 28, true) & 16383 }
  if (kind === 'VP8X') return { format, orientation, width: 1 + (u32(b, 24, true) & 0xffffff), height: 1 + (u32(b, 26, true) >>> 8) }
  return null
}

async function itemHeader(read: Reader, size: number, format: Format) {
  // A grid can list its tiles before the full image.
  let complete = true
  let largest: ImageHeader | null = null
  let nestedSteps = MAX_STEPS
  const path = ['meta', 'iprp', 'ipco', 'ispe']
  async function walk(i: number, end: number, depth: number) {
    for (let step = 0; i + 8 <= end && step < MAX_STEPS; step++) {
      if (depth && nestedSteps-- <= 0) break
      const box = await read(i, 28)
      const start = u32(box, 0) === 1 ? 16 : 8
      const len = boxLength(box, end - i)
      // Only photo data running past the end means a cut-off file: some phones add their own bytes after the picture.
      const bad = box.length < start || len < start || len > end - i
      if (bad && depth === 0 && ['ftyp', 'meta', 'mdat', 'idat'].includes(tag(box, 4))) complete = false
      if (bad) break
      if (tag(box, 4) === path[depth]) {
        if (depth < 3) await walk(i + start + (depth === 0 ? 4 : 0), i + len, depth + 1)
        else if (len >= start + 12 && box.length >= start + 12) {
          const width = u32(box, start + 4), height = u32(box, start + 8)
          if (width && height && (!largest || width * height > largest.width * largest.height)) {
            largest = { format, width, height, orientation: 1 }
          }
        }
      }
      i += len
    }
  }
  await walk(0, size, 0)
  return { complete, header: largest }
}

/** Reads the stored size and orientation without decoding the picture. */
export async function readImageHeader(read: Reader, size: number, sig?: Uint8Array): Promise<ImageHeader | null> {
  const bytes = sig ?? await read(0, 256)
  const format = photoFormat(bytes)
  if (format === 'jpeg') return jpegHeader(read, size)
  if (format === 'png') return pngHeader(read, size)
  if (format === 'webp') return webpHeader(bytes)
  return format ? (await itemHeader(read, size, format)).header : null
}

export async function openPhoto<T extends { width: number; height: number }>(
  file: File, browser: (header: ImageHeader | null) => Promise<T>, worker: () => Promise<T>,
): Promise<T> {
  if (file.size > PHOTO_MAX.bytes) throw new PhotoTooLarge()
  const read = blobReader(file)
  const sig = await read(0, 256)
  const format = photoFormat(sig)
  let header: ImageHeader | null
  if (format === 'heif' || format === 'avif') {
    const item = await itemHeader(read, file.size, format)
    if (!item.complete) {
      if (format === 'heif') throw new HeifError()
      throw new Error('incomplete')
    }
    header = item.header
  } else {
    header = await readImageHeader(read, file.size, sig).catch(() => null)
  }
  const pixels = header ? header.width * header.height : 0
  if (pixels > PHOTO_MAX.browser) throw new PhotoTooLarge()
  if (!(await jpegComplete(read, file.size))) throw new Error('incomplete')
  let image: T
  try {
    image = await browser(format === 'jpeg' || format === 'png' ? header : null)
  } catch (error) {
    if (format !== 'heif') {
      if (!format && (/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name))) throw new HeifError()
      throw error
    }
    if (pixels > PHOTO_MAX.worker) throw new PhotoTooLarge()
    try {
      return await worker()
    } catch (failure) {
      if (failure instanceof PhotoTooLarge) throw failure
      throw new HeifError()
    }
  }
  if (image.width * image.height > PHOTO_MAX.browser) {
    if ('close' in image && typeof image.close === 'function') image.close()
    throw new PhotoTooLarge()
  }
  return image
}

/** The size the picture shows at once turned: orientations 5 to 8 swap width and height. */
export function orientedSize(h: ImageHeader): { width: number; height: number } {
  return h.orientation >= 5 ? { width: h.height, height: h.width } : { width: h.width, height: h.height }
}

/**
 * Decoder options that bring the turned picture's long side down to `max`, with the same rounding the canvas
 * resize uses. Empty when the size is unknown or already within `max` (never upscales).
 */
export function boundedResize(h: ImageHeader | null, max: number): ResizeOptions {
  if (!h) return {}
  const { width, height } = orientedSize(h)
  const long = Math.max(width, height)
  if (!(long > max)) return {}
  const s = max / long
  return { resizeWidth: Math.max(2, Math.round(width * s)), resizeHeight: Math.max(2, Math.round(height * s)), resizeQuality: 'high' }
}

/**
 * A JPEG cut short (an interrupted download or transfer) still decodes its top rows, with the rest blank.
 * Walk the segments to the image data and look for its end marker; inside the data a 0xFF byte is always
 * followed by 0x00 or a restart marker, so 0xFF 0xD9 there can only be the real end. The data is scanned in
 * chunks, so the whole file is never held at once. Anything that is not a JPEG passes.
 */
export async function jpegComplete(read: Reader, size: number, chunk = 1 << 20): Promise<boolean> {
  const sig = await read(0, 2)
  if (size < 4 || sig[0] !== 0xff || sig[1] !== 0xd8) return true
  let i = 2
  for (;;) {
    if (i + 4 > size) return false
    const h = await read(i, 4)
    if (h[0] !== 0xff) return false
    const m = h[1]
    if (m === 0xff) { i++; continue }
    if (m === 0xda) break // start of scan: the image data follows
    if (m === 0xd9) return false
    i += 2 + u16(h, 2)
  }
  // From the scan header on, the first 0xFF 0xD9 ends the image. Chunks overlap by one byte, so a marker split
  // across two reads is still found.
  for (let k = i + 2; k + 1 < size; k += chunk - 1) {
    const b = await read(k, chunk)
    for (let j = 0; j + 1 < b.length; j++) if (b[j] === 0xff && b[j + 1] === 0xd9) return true
    if (b.length < chunk) break
  }
  return false
}
