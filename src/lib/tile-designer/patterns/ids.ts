export const GENERATED_IDS = ['labyrinth', 'weave', 'whirl', 'drops', 'grain', 'craters', 'dunes'] as const
export const RECIPE_IDS = ['dots', 'bricks', 'herringbone', 'river', 'petals', 'pebbles', 'rings', 'blocks', 'crosses'] as const
export const NEW_FAMILY_IDS = [...GENERATED_IDS, ...RECIPE_IDS] as const

export type GeneratedId = typeof GENERATED_IDS[number]
export type RecipeId = typeof RECIPE_IDS[number]
export type NewFamilyId = typeof NEW_FAMILY_IDS[number]

export function isNewFamily(id: string): id is NewFamilyId {
  return NEW_FAMILY_IDS.some(family => family === id)
}

export function isGenerated(id: NewFamilyId): id is GeneratedId {
  return GENERATED_IDS.some(family => family === id)
}
