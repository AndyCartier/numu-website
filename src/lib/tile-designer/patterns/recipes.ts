import type { Recipe } from './builder'
import type { RecipeId } from './ids'

type Layer = Recipe['layers'][number]

export const RECIPE_DEFAULTS = {
  dots: { size: 0.6, mix: 0.7 },
  bricks: { size: 0.7, soft: 0.6, mix: 0.6 },
  herringbone: { size: 0.7, soft: 0.5 },
  river: { width: 0.5, bend: 0.7 },
  petals: { size: 0.6, turn: 0.3 },
  pebbles: { size: 0.6, mix: 0.6 },
  rings: { size: 0.5, width: 0.5 },
  blocks: { size: 0.6, bend: 0.7, soft: 0.6 },
  crosses: { size: 0.7, turn: 0.6, width: 0.5 },
}

function single(depthMm: number, grid: Layer['grid'], shape: Layer['shape'], change?: Layer['change']): Recipe {
  return { depthMm, layers: [{ grid, shape, change }] }
}

export function recipe(id: Exclude<RecipeId, 'river'>, p: Record<string, number>, span: number): Recipe {
  const size = 0.65 + 0.35 * p.size
  switch (id) {
    case 'dots': return single(10, { type: 'triangular', spacing: 62 }, { type: 'dome', size }, [
      { type: 'attractor', x: 0.2, y: 0.15, radius: 0.6, to: 'size', amount: 0.55 * p.mix },
    ])
    case 'bricks': return single(14, { type: 'brick', spacing: 130 }, { type: 'brick', size, soft: p.soft }, [
      { type: 'random', to: 'height', amount: 0.85 * p.mix },
    ])
    case 'herringbone': return single(11, { type: 'herringbone', spacing: 100 }, { type: 'brick', size, soft: p.soft })
    case 'petals': return single(12, { type: 'radial', spacing: Math.min(75, span / 5.2) },
      { type: 'petal', size: 0.7 + 0.55 * p.size, turn: 90 * p.turn })
    case 'pebbles': return single(13, { type: 'scatter', spacing: 75, seed: 4 }, { type: 'dome', size: 0.75 + 0.5 * p.size }, [
      { type: 'random', to: 'size', amount: 0.42 * p.mix },
    ])
    case 'rings': return single(10, { type: 'square', spacing: 210, stretch: 0.6, dy: span / 4 }, { type: 'ring', size: 1.16 + 0.43 * p.size, width: p.width })
    case 'blocks': return single(13, { type: 'square', spacing: 80, warp: Math.min(32, span / 8) * p.bend },
      { type: 'block', size, soft: p.soft })
    case 'crosses': return single(10, { type: 'square', spacing: 100 },
      { type: 'cross', size: 0.66 + 0.32 * p.size, turn: 45 * p.turn, width: p.width })
  }
}
