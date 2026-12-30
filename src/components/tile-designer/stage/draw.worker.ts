import type { Drawing, SizeSpec } from '@/lib/tile-designer/types'
import { previewPicture } from './drawPicture'

self.onmessage = ({ data }: MessageEvent<{ revision: number; drawing: Drawing; size: SizeSpec }>) => {
  const image = previewPicture(data.drawing, data.size)
  self.postMessage({ revision: data.revision, image }, { transfer: [image.data.buffer] })
}
