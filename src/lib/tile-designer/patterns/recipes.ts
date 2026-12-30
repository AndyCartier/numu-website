import type { Recipe } from './builder'
import type { RecipeId } from './ids'

type Layer = Recipe['layers'][number]

function single(grid: Layer['grid'], shape: Layer['shape'], change?: Layer['change']): Recipe {
  return { depthMm: 18, layers: [{ grid, shape, change }] }
}

export const RECIPES: Record<RecipeId, Recipe> = {
  dots: single({ type: 'triangular', spacing: 62 }, { type: 'dome', size: 0.8 }, [
    { type: 'attractor', x: 0.2, y: 0.15, radius: 0.6, to: 'size', amount: 0.4 },
  ]),
  bricks: single({ type: 'brick', spacing: 130 }, { type: 'brick', size: 0.92 }, [
    { type: 'random', to: 'height', amount: 0.6 },
  ]),
  herringbone: single({ type: 'herringbone', spacing: 100 }, { type: 'brick', size: 0.92 }),
  river: single({ type: 'truchet', spacing: 100, seed: 7 }, { type: 'arcs', size: 1 }),
  petals: single({ type: 'radial', spacing: 75 }, { type: 'petal', size: 1 }),
  pebbles: single({ type: 'scatter', spacing: 75, seed: 4 }, { type: 'dome', size: 1.05 }, [
    { type: 'random', to: 'size', amount: 0.25 },
  ]),
  rings: single({ type: 'square', spacing: 100 }, { type: 'ring', size: 1.45 }),
  blocks: single({ type: 'square', spacing: 80, warp: 22 }, { type: 'block', size: 0.85 }),
  crosses: single({ type: 'square', spacing: 90, angle: 27 }, { type: 'cross', size: 0.95 }),
}
