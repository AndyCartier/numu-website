/**
 * Plain ownership text inside a saved JPEG: an EXIF block with a description and a copyright line. The same words
 * go into every picture: nothing about the design, the visitor or a place. Anyone can strip it; it informs, it does
 * not protect.
 */
export const IMAGE_DESCRIPTION = 'Visualisation study by NUMU Biotech, numu.bio'
export const IMAGE_COPYRIGHT = 'Copyright NUMU Biotech, numu.bio'

/** The APP1 segment: big-endian TIFF with ImageDescription (0x010e) and Copyright (0x8298). */
function segment(): Uint8Array {
  const texts: [number, string][] = [[0x010e, IMAGE_DESCRIPTION], [0x8298, IMAGE_COPYRIGHT]]
  const tiff: number[] = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, texts.length]
  const u16 = (n: number) => [n >> 8 & 255, n & 255], u32 = (n: number) => [...u16(n >>> 16), ...u16(n)]
  let at = 8 + 2 + texts.length * 12 + 4
  const data: number[] = []
  for (const [tag, text] of texts) {
    const bytes = [...text].map(c => c.charCodeAt(0) & 127)
    bytes.push(0)
    tiff.push(...u16(tag), ...u16(2), ...u32(bytes.length), ...u32(at))
    data.push(...bytes)
    at += bytes.length
  }
  tiff.push(0, 0, 0, 0, ...data)
  // Whole groups of three bytes, so a base64 picture can take the block without being encoded again.
  while ((tiff.length + 10) % 3) tiff.push(0)
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]
  return Uint8Array.from([0xff, 0xe1, ...u16(body.length + 2), ...body])
}

/** The same JPEG with the text added. Anything that is not a JPEG, or already has it, comes back unchanged. */
export function addImageInfo(jpeg: Uint8Array): Uint8Array {
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) return jpeg
  // The block goes after the JFIF header a browser writes, where readers expect it.
  const at = jpeg[3] === 0xe0 ? 4 + (jpeg[4] << 8 | jpeg[5]) : 2
  if (at + 2 > jpeg.length || jpeg[at] !== 0xff || jpeg[at + 1] === 0xe1) return jpeg
  const info = segment()
  const out = new Uint8Array(jpeg.length + info.length)
  out.set(jpeg.subarray(0, at))
  out.set(info, at)
  out.set(jpeg.subarray(at), at + info.length)
  return out
}

/** For a data URL, as canvas.toDataURL('image/jpeg') gives it. */
export function addImageInfoToUrl(url: string): string {
  const head = 'data:image/jpeg;base64,'
  if (!url.startsWith(head)) return url
  // The first bytes hold every header, so only they are decoded: 64 characters, 48 bytes.
  const cut = Math.min(url.length, head.length + 64)
  const first = atob(url.slice(head.length, cut))
  const src = Uint8Array.from(first, c => c.charCodeAt(0))
  const made = addImageInfo(src)
  if (made === src) return url
  return head + btoa(String.fromCharCode(...made)) + url.slice(cut)
}
