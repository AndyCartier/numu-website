import { drawingField } from '@/lib/tile-designer/drawing/field'
import { tileBounds, tileOutline } from '@/lib/tile-designer/outline'
import type { Drawing, Heightfield, SizeSpec } from '@/lib/tile-designer/types'

type Grid = Pick<Heightfield, 'nx' | 'ny' | 'cellMm' | 'data' | 'mask'>

export function faceStyle(size: SizeSpec) {
  const { widthMm: w, heightMm: h } = tileBounds(size)
  const outline = tileOutline(size).map(([x, y]) => (50 + x * 100 / w) + '% ' + (50 - y * 100 / h) + '%')
  return { clipPath: 'polygon(' + outline.join(',') + ')', aspectRatio: String(w / h) }
}

// Positive y points up on the solid. Light comes from the top left of the sheet.
export function shade({ nx, ny, cellMm, data, mask }: Grid) {
  const image = new ImageData(nx, ny)
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      const left = i && mask[k - 1] ? k - 1 : k
      const right = i + 1 < nx && mask[k + 1] ? k + 1 : k
      const bottom = j && mask[k - nx] ? k - nx : k
      const top = j + 1 < ny && mask[k + nx] ? k + nx : k
      const dx = !mask[k] ? 0 : (data[right] - data[left]) / (2 * cellMm)
      const dy = !mask[k] ? 0 : (data[top] - data[bottom]) / (2 * cellMm)
      const tone = 94 + 200 * (0.48 + 0.74 * dx - 0.47 * dy) / Math.hypot(1, dx, dy)
      const p = 4 * ((ny - 1 - j) * nx + i)
      image.data[p] = tone + 10
      image.data[p + 1] = tone + 2
      image.data[p + 2] = tone - 12
      image.data[p + 3] = 255
    }
  }
  return image
}

export function previewPicture(drawing: Drawing, size: SizeSpec) {
  return reliefPicture(drawingField(drawing, size, 4), size, 4)
}

export function reliefPicture(field: { height: (x: number, y: number) => number; depthMm: number }, size: SizeSpec, cellMm: number) {
  const { widthMm, heightMm } = tileBounds(size)
  const nx = Math.ceil(widthMm / cellMm) + 1, ny = Math.ceil(heightMm / cellMm) + 1
  const data = new Float32Array(nx * ny)
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      data[j * nx + i] = field.depthMm * field.height((i - (nx - 1) / 2) * cellMm, (j - (ny - 1) / 2) * cellMm)
    }
  }
  return shade({ nx, ny, cellMm, data, mask: new Uint8Array(data.length).fill(1) })
}

export function paint(canvas: HTMLCanvasElement, image: ImageData) {
  canvas.width = image.width
  canvas.height = image.height
  canvas.getContext('2d')?.putImageData(image, 0, 0)
}
