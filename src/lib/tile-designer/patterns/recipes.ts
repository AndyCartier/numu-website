import type { Recipe } from './builder'
import type { RecipeId } from './ids'

type Layer = Recipe['layers'][number]

export const RECIPE_DEFAULTS = {
  dots: { size: 0.6, mix: 0.7 },
  bricks: { size: 0.7, soft: 0.6, mix: 0.6 },
  herringbone: { size: 0.7, soft: 0.5 },
  river: { width: 0.5, bend: 0.95 },
  petals: { size: 0.6, turn: 0.3 },
  pebbles: { size: 0.6, mix: 0.6 },
  rings: { size: 0.5, width: 0.5 },
  blocks: { size: 0.6, bend: 0.7, soft: 0.6 },
  crosses: { size: 0.7, turn: 0.45, width: 0.5 },
}

function single(depthMm: number, grid: Layer['grid'], shape: Layer['shape'], change?: Layer['change']): Recipe {
  return { depthMm, layers: [{ grid, shape, change }] }
}

export function recipe(id: Exclude<RecipeId, 'river'>, p: Record<string, number>, span: number): Recipe {
  const size = 0.65 + 0.35 * p.size
  switch (id) {
    case 'dots': return single(15, { type: 'triangular', spacing: span / 5 }, { type: 'dome', size }, [
      { type: 'attractor', x: 0.2, y: 0.15, radius: 0.6, to: 'size', amount: 0.37 * p.mix },
    ])
    // The brick lattice advances by half its spacing on each row.
    case 'bricks': return single(24, { type: 'brick', spacing: span * 0.4, stretch: 5 / 6 },
      { type: 'softBrick', size: 0.72 + 0.19 * p.size, soft: p.soft }, [
        { type: 'random', to: 'height', amount: 0.5 * p.mix },
      ])
    case 'herringbone': return single(15, { type: 'herringbone', spacing: span / 3 }, { type: 'brick', size, soft: p.soft })
    case 'petals': return single(17, { type: 'radial', spacing: span / 5.1 },
      { type: 'petal', size: 0.83 + 0.42 * p.size, turn: 90 * p.turn })
    case 'pebbles': return single(18, { type: 'scatter', spacing: span / 4, seed: 4 },
      { type: 'dome', size: 0.61 + 0.31 * p.size }, [
        { type: 'random', to: 'size', amount: 0.21 * p.mix },
      ])
    case 'rings': return single(17, { type: 'square', spacing: span / 3 },
      { type: 'ring', size: 0.92 + 0.14 * p.size, width: p.width })
    case 'blocks': return single(12, { type: 'square', spacing: span / 5, warp: span * 0.063 * p.bend },
      { type: 'block', size: 0.59 + 0.36 * p.size, soft: p.soft })
    case 'crosses': return single(12, { type: 'square', spacing: span / 3 },
      { type: 'cross', size: 0.66 + 0.29 * p.size, turn: 45 * p.turn, width: p.width })
  }
}
