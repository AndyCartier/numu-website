/**
 * Reads what a picture is before it is decoded: its format, its stored size and its EXIF turn, from a few small
 * reads of the file's header. The photo wall uses it to ask the browser's decoder for the working size directly,
 * so a large photo (an 8000 px JPEG) is never held in memory at full size. Formats it does not know (WebP, HEIC,
 * AVIF, GIF) give no size, and the photo is decoded as before.
 *
 * Every read is bounded: segment headers are a few bytes each, the EXIF block at most 64 KB, and the walk stops
 * after a fixed number of segments or chunks.
 */

/** Reads `length` bytes from `offset` (fewer at the end of the file). */
export type Reader = (offset: number, length: number) => Promise<Uint8Array>

export type ImageHeader = {
  format: 'jpeg' | 'png'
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

/** The picture's format, stored size and EXIF turn, or null for a format this does not read or a damaged header. */
export async function readImageHeader(read: Reader, size: number): Promise<ImageHeader | null> {
  const sig = await read(0, 8)
  if (sig.length >= 3 && sig[0] === 0xff && sig[1] === 0xd8 && sig[2] === 0xff) return jpegHeader(read, size)
  if (sig.length === 8 && sig[0] === 0x89 && sig[1] === 0x50 && sig[2] === 0x4e && sig[3] === 0x47 && sig[4] === 0x0d && sig[5] === 0x0a && sig[6] === 0x1a && sig[7] === 0x0a) return pngHeader(read, size)
  return null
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
