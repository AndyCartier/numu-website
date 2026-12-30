import { defaultDesignShape, selectFamily } from '@/lib/tile-designer/families'
import { buildHeightfield } from '@/lib/tile-designer/heightfield'
import type { NewFamilyId } from '@/lib/tile-designer/patterns/ids'
import type { ShapeSpec, SizeSpec } from '@/lib/tile-designer/types'

type Request = NewFamilyId | { shape: ShapeSpec; size: SizeSpec }

function thumbnail(id: NewFamilyId) {
  const shape = defaultDesignShape()
  const size = { outline: 'square', widthMm: 300, heightMm: 300 } as const
  const { data, nx, ny, cellMm } = buildHeightfield({ ...shape, ...selectFamily(shape, id) }, size)
  const image = new ImageData(nx, ny)
  // Side light from the upper left, using the slopes of the finished relief.
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      const i = y * nx + x
      const dx = (data[x < nx - 1 ? i + 1 : i] - data[x ? i - 1 : i]) / (2 * cellMm)
      const dy = (data[y < ny - 1 ? i + nx : i] - data[y ? i - nx : i]) / (2 * cellMm)
      const light = (0.48 + 0.74 * dx + 0.47 * dy) / Math.hypot(1, dx, dy)
      const tone = 94 + 200 * light
      image.data[4 * i] = tone + 10
      image.data[4 * i + 1] = tone + 2
      image.data[4 * i + 2] = tone - 12
      image.data[4 * i + 3] = 255
    }
  }
  return image
}

self.onmessage = ({ data }: MessageEvent<Request>) => {
  if (typeof data === 'string') self.postMessage(thumbnail(data))
  else self.postMessage(buildHeightfield(data.shape, data.size, { cellMm: 8 }))
}
