import { addImageInfoToUrl } from './jpegInfo'

/** Browser only. Re-encodes an image as JPEG, scaled so the longest side is at most maxSide (never enlarged).
 *  `info` adds NUMU's copyright text: leave it out for a visitor's own photo. */

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Image could not be loaded'))
    img.src = src
  })
}

export async function compressDataUrl(src: string | HTMLCanvasElement, maxSide = 1600, quality = 0.82, info = true): Promise<string> {
  let w: number, h: number
  let source: CanvasImageSource
  if (typeof src === 'string') {
    const img = await loadImage(src)
    source = img; w = img.naturalWidth; h = img.naturalHeight
  } else {
    source = src; w = src.width; h = src.height
  }
  if (!w || !h) throw new Error('Image is empty')
  const scale = Math.min(1, maxSide / Math.max(w, h))
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(w * scale))
  out.height = Math.max(1, Math.round(h * scale))
  const ctx = out.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, out.width, out.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, out.width, out.height)
  const url = out.toDataURL('image/jpeg', Math.min(1, Math.max(0.1, quality)))
  out.width = 0; out.height = 0
  return info ? addImageInfoToUrl(url) : url
}
