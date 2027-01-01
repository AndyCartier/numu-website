import { addImageInfo } from '@/lib/tile-designer/jpegInfo'
import { drawWallLabel, labelHeight } from './stamp'

export { markFonts } from './stamp'

export type PostShape = 'portrait' | 'square'
export const POST_SIZE: Record<PostShape, [number, number]> = { portrait: [1080, 1350], square: [1080, 1080] }

/**
 * The part of `src` with the post's shape, as large as fits, centred on `focus` (src pixels) and kept inside the
 * picture, scaled to w x h. Without a focus the middle is kept.
 */
export function cropTo(src: HTMLCanvasElement, w: number, h: number, focus?: [number, number], canvasHeight = h): HTMLCanvasElement {
  const out = document.createElement('canvas')
  out.width = w
  out.height = canvasHeight
  const ctx = out.getContext('2d')
  if (!ctx || src.width < 1 || src.height < 1) return out
  const scale = Math.max(w / src.width, h / src.height)
  const cw = w / scale, ch = h / scale
  const fx = focus?.[0] ?? src.width / 2, fy = focus?.[1] ?? src.height / 2
  const sx = Math.min(src.width - cw, Math.max(0, fx - cw / 2))
  const sy = Math.min(src.height - ch, Math.max(0, fy - ch / 2))
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, sx, sy, cw, ch, 0, 0, w, h)
  return out
}

type PostOptions = {
  sample?: HTMLCanvasElement
  name: string
  code: string
  values: string
  dir?: 'ltr' | 'rtl'
  focus?: [number, number]
}

export function postPictureSize(shape: PostShape): [number, number] {
  const [w, h] = POST_SIZE[shape]
  return [w, h - labelHeight(w)]
}

/** Crop only the picture area. The footer never covers the tile or the selected point on a wall. */
export function makePost(src: HTMLCanvasElement, shape: PostShape, opts: PostOptions) {
  const [w, h] = POST_SIZE[shape]
  const [, pictureH] = postPictureSize(shape)
  const out = cropTo(src, w, pictureH, opts.focus, h)
  drawWallLabel(out, opts)
  return out
}

export function toJpegBlob(canvas: HTMLCanvasElement, quality = 0.9): Promise<Blob | null> {
  return new Promise(resolve => {
    try {
      canvas.toBlob(async b => {
        try { resolve(b && new Blob([addImageInfo(new Uint8Array(await b.arrayBuffer())) as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })) } catch { resolve(b) }
      }, 'image/jpeg', quality)
    } catch { resolve(null) }
  })
}
