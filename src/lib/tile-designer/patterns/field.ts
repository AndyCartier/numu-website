import { normSize } from '../outline'
import type { SizeSpec } from '../types'
import { recipeField } from './builder'
import { generatedField, GENERATOR_DEFAULTS } from './generators'
import { isGenerated, type NewFamilyId } from './ids'
import { RECIPES } from './recipes'

type PatternField = { height: (x: number, y: number) => number; depthMm: number }

const fields = new Map<string, PatternField>()
const CACHE_SIZE = 24

export function patternField(id: NewFamilyId, size: SizeSpec, seed = 1, controls: Record<string, number> = {}): PatternField {
  const tile = normSize(size)
  const generated = isGenerated(id)
  const values: Record<string, number> = {}
  if (generated) {
    for (const [key, fallback] of Object.entries(GENERATOR_DEFAULTS[id])) {
      const value = controls[key]
      values[key] = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback
    }
  }
  seed = Number.isFinite(seed) ? Math.floor(seed) : 1
  const key = JSON.stringify([id, tile.outline, tile.widthMm, tile.heightMm, seed, Object.values(values)])
  const cached = fields.get(key)
  if (cached) {
    fields.delete(key)
    fields.set(key, cached)
    return cached
  }
  const field = generated ? generatedField(id, tile, seed, values) : recipeField(RECIPES[id], tile, seed)
  fields.set(key, field)
  if (fields.size > CACHE_SIZE) {
    const oldest = fields.keys().next()
    if (!oldest.done) fields.delete(oldest.value)
  }
  return field
}
