import { builderField, type Recipe } from '@/lib/tile-designer/builder'
import { buildHeightfield } from '@/lib/tile-designer/heightfield'
import type { ShapeSpec, SizeSpec } from '@/lib/tile-designer/types'
import { reliefPicture, shade } from './drawPicture'

export type Preview = { size: SizeSpec; shape: ShapeSpec; recipes: Recipe[]; final: boolean }

self.onmessage = ({ data }: MessageEvent<Preview>) => {
  const { size, shape, recipes, final } = data
  const images = recipes.map((recipe, i) => final && i === 0
    ? shade(buildHeightfield({ ...shape, recipe }, size))
    : reliefPicture(builderField(recipe, size), size, i ? 5 : 3))
  self.postMessage(images, { transfer: images.map(image => image.data.buffer) })
}
