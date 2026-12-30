/**
 * Tile designer: the shape families as the visitor sees them.
 * Controls are normalised 0..1 with feel words at each end. The geometry that each control drives
 * lives in heightfield.ts; this file only holds names, words, defaults and presets.
 */
import { ROUND2_FAMILIES } from './copyRound2'
import { MOULD } from './limits'
import { RECIPE_DEFAULTS } from './patterns/recipes'
import { GENERATOR_DEFAULTS } from './patterns/generators'
import { isNewFamily, NEW_FAMILY_IDS, type NewFamilyId } from './patterns/ids'
import type { FamilyDef, FamilyId, ShapeSpec, TileDesign } from './types'

export const FAMILIES: FamilyDef[] = [
  {
    id: 'pillow',
    name: 'Pillow',
    blurb: 'A soft cushion rising from a calm edge.',
    organic: true,
    controls: [
      { key: 'fullness', label: 'Fullness', left: 'Gentle', right: 'Full', default: 0.6 },
      { key: 'plan', label: 'Outline', left: 'Round', right: 'Square', default: 0.7 },
      { key: 'cushions', label: 'Cushions', left: 'One', right: 'Many', default: 0 },
      { key: 'life', label: 'Character', left: 'Still', right: 'Lively', default: 0.25 },
    ],
    presets: [
      { name: 'Cushion', controls: { fullness: 0.7, plan: 0.8, cushions: 0, life: 0.2 } },
      { name: 'Dome', controls: { fullness: 0, plan: 0, cushions: 0, life: 0 } },
      { name: 'Quilted', controls: { fullness: 0.75, plan: 0.85, cushions: 0.5, life: 0.2 } },
    ],
  },
  {
    id: 'fluted',
    name: 'Fluted',
    blurb: 'Parallel ribs with rounded crests, like a reeded column.',
    organic: false,
    controls: [
      { key: 'ribs', label: 'Ribs', left: 'Fewer', right: 'More', default: 0.55 },
      { key: 'weight', label: 'Rib width', left: 'Slim', right: 'Broad', default: 0.5 },
      { key: 'direction', label: 'Direction', left: 'Upright', right: 'Level', default: 0 },
      { key: 'rhythm', label: 'Rhythm', left: 'Steady', right: 'Alternating', default: 0 },
    ],
    presets: [
      { name: 'Reed', controls: { ribs: 0.8, weight: 0.45, direction: 0, rhythm: 0 } },
      { name: 'Column', controls: { ribs: 0.2, weight: 0.6, direction: 0, rhythm: 0 } },
      { name: 'Cadence', controls: { ribs: 0.6, weight: 0.5, direction: 1, rhythm: 0.6 } },
    ],
  },
  {
    id: 'terrace',
    name: 'Terrace',
    blurb: 'Flat stepped plateaus with soft risers, like a contour map.',
    organic: true,
    controls: [
      { key: 'steps', label: 'Steps', left: 'Few', right: 'Many', default: 0.45 },
      { key: 'scale', label: 'Scale', left: 'Broad', right: 'Close', default: 0.35 },
      { key: 'flow', label: 'Flow', left: 'Calm', right: 'Lively', default: 0.3 },
      { key: 'rise', label: 'Rise', left: 'Centred', right: 'Scattered', default: 0.3 },
    ],
    presets: [
      { name: 'Contour', controls: { steps: 0.5, scale: 0.4, flow: 0.3, rise: 0.4 } },
      { name: 'Mesa', controls: { steps: 0.1, scale: 0.15, flow: 0.15, rise: 0.1 } },
      { name: 'Field', controls: { steps: 0.6, scale: 0.6, flow: 0.45, rise: 0.5 } },
    ],
  },
  {
    id: 'cell',
    name: 'Cell',
    blurb: 'Shallow rounded cells, gathered like pebbles.',
    organic: true,
    controls: [
      { key: 'size', label: 'Cells', left: 'Small', right: 'Large', default: 0.5 },
      { key: 'order', label: 'Order', left: 'Even', right: 'Wild', default: 0.45 },
      { key: 'gap', label: 'Seams', left: 'Tight', right: 'Open', default: 0.3 },
      { key: 'crown', label: 'Crown', left: 'Flat', right: 'Domed', default: 0.55 },
    ],
    presets: [
      { name: 'Pebble', controls: { size: 0.55, order: 0.6, gap: 0.3, crown: 0.75 } },
      { name: 'Comb', controls: { size: 0.5, order: 0, gap: 0.25, crown: 0.35 } },
      { name: 'Tissue', controls: { size: 0.2, order: 0.85, gap: 0.15, crown: 0.5 } },
    ],
  },
  {
    id: 'coffer',
    name: 'Coffer',
    blurb: 'Recessed pockets with flat floors, set in a quiet grid.',
    organic: false,
    controls: [
      { key: 'pockets', label: 'Pockets', left: 'Few', right: 'Many', default: 0.5 },
      { key: 'ribs', label: 'Frame', left: 'Fine', right: 'Heavy', default: 0.35 },
      { key: 'layout', label: 'Pattern', left: 'Square', right: 'Hex', default: 0 },
      { key: 'corners', label: 'Corners', left: 'Squared', right: 'Rounded', default: 0.35 },
    ],
    presets: [
      { name: 'Grid', controls: { pockets: 1, ribs: 0.2, layout: 0, corners: 0.1 } },
      { name: 'Hive', controls: { pockets: 1, ribs: 0.3, layout: 1, corners: 0.3 } },
      { name: 'Lantern', controls: { pockets: 0, ribs: 0.55, layout: 0, corners: 1 } },
    ],
  },
  {
    id: 'arc',
    name: 'Arc',
    blurb: 'Overlapping circular arcs, like scales, that run on from tile to tile.',
    organic: false,
    controls: [
      { key: 'scale', label: 'Arcs', left: 'Small', right: 'Large', default: 0.5 },
      { key: 'ridge', label: 'Line', left: 'Fine', right: 'Bold', default: 0.35 },
      { key: 'scoop', label: 'Hollow', left: 'Flat', right: 'Scooped', default: 0.2 },
      { key: 'facing', label: 'Facing', left: 'Rising', right: 'Hanging', default: 0 },
    ],
    presets: [
      { name: 'Scallop', controls: { scale: 0.5, ridge: 0.3, scoop: 1, facing: 0 } },
      { name: 'Shingle', controls: { scale: 0.5, ridge: 0.8, scoop: 0, facing: 1 } },
      { name: 'Fan', controls: { scale: 1, ridge: 0.7, scoop: 0.4, facing: 0 } },
    ],
  },
  ...ROUND2_FAMILIES,
]

const NEW_FAMILY_COPY: Record<NewFamilyId, [name: string, blurb: string, organic: boolean]> = {
  labyrinth: ['Labyrinth', 'Winding paths with soft shoulders.', true],
  weave: ['Weave', 'Bands pass over and under one another.', false],
  whirl: ['Whirl', 'Curved arms spiral out from the eye, one figure per tile.', false],
  drops: ['Drops', 'Ripples meet and cross, one figure per tile.', true],
  grain: ['Wood grain', 'Fine ridges bend around knots.', true],
  craters: ['Craters', 'Rounded rims surround shallow bowls.', true],
  dunes: ['Dunes', 'Long ridges rise and fall in waves.', true],
  dots: ['Growing dots', 'Rounded dots vary in size across the tile.', false],
  bricks: ['Soft bricks', 'Staggered bricks with rounded edges.', true],
  herringbone: ['Herringbone', 'Alternating raised bars meet at right angles.', false],
  river: ['River', 'Parallel ribbons wind across the tile.', true],
  petals: ['Target petals', 'Petals turn around a central point, one figure per tile.', false],
  pebbles: ['Pebbles', 'Soft mounds scattered across the surface.', true],
  rings: ['Linked rings', 'Rounded loops overlap in a regular grid.', false],
  blocks: ['Warped blocks', 'Rounded squares follow a gently bending grid.', false],
  crosses: ['Tilted crosses', 'Rounded crosses tilt together.', false],
}

const PATTERN_CONTROLS: Record<NewFamilyId, Pick<FamilyDef, 'controls' | 'presets'>> = {
  labyrinth: {
    controls: [
      { key: 'size', label: 'Paths', left: 'Fine', right: 'Broad', default: GENERATOR_DEFAULTS.labyrinth.size },
      { key: 'islands', label: 'Islands', left: 'Joined', right: 'Broken', default: GENERATOR_DEFAULTS.labyrinth.islands },
      { key: 'comb', label: 'Order', left: 'Wandering', right: 'Combed', default: GENERATOR_DEFAULTS.labyrinth.comb },
    ],
    presets: [
      { name: 'Maze', controls: GENERATOR_DEFAULTS.labyrinth },
      { name: 'Islets', controls: { size: 0.6, islands: 1, comb: 0.1 } },
      { name: 'Furrows', controls: { size: 0.12, islands: 0.15, comb: 1 } },
    ],
  },
  weave: {
    controls: [
      { key: 'size', label: 'Bands', left: 'Fine', right: 'Broad', default: GENERATOR_DEFAULTS.weave.size },
      { key: 'band', label: 'Weave', left: 'Open', right: 'Tight', default: GENERATOR_DEFAULTS.weave.band },
      { key: 'flat', label: 'Bands', left: 'Round', right: 'Flat', default: GENERATOR_DEFAULTS.weave.flat },
    ],
    presets: [
      { name: 'Basket', controls: GENERATOR_DEFAULTS.weave },
      { name: 'Lattice', controls: { size: 1, band: 0, flat: 0.05 } },
      { name: 'Ribbon', controls: { size: 0, band: 1, flat: 1 } },
    ],
  },
  whirl: {
    controls: [
      { key: 'arms', label: 'Arms', left: 'Few', right: 'Many', default: GENERATOR_DEFAULTS.whirl.arms },
      { key: 'twist', label: 'Turn', left: 'Slight', right: 'Strong', default: GENERATOR_DEFAULTS.whirl.twist },
      { key: 'offset', label: 'Eye', left: 'Centred', right: 'Aside', default: GENERATOR_DEFAULTS.whirl.offset },
    ],
    presets: [
      { name: 'Spiral', controls: GENERATOR_DEFAULTS.whirl },
      { name: 'Pinwheel', controls: { arms: 0, twist: 0.9, offset: 0 } },
      { name: 'Fan', controls: { arms: 0.75, twist: 0.1, offset: 1 } },
    ],
  },
  drops: {
    controls: [
      { key: 'size', label: 'Rings', left: 'Fine', right: 'Broad', default: GENERATOR_DEFAULTS.drops.size },
      { key: 'drops', label: 'Drops', left: 'One', right: 'Many', default: GENERATOR_DEFAULTS.drops.drops },
      { key: 'fade', label: 'Fade', left: 'Far', right: 'Near', default: GENERATOR_DEFAULTS.drops.fade },
    ],
    presets: [
      { name: 'Ripples', controls: GENERATOR_DEFAULTS.drops },
      { name: 'Pool', controls: { size: 0.85, drops: 0, fade: 0.15 } },
      { name: 'Rain', controls: { size: 0.15, drops: 1, fade: 0.9 } },
    ],
  },
  grain: {
    controls: [
      { key: 'size', label: 'Grain', left: 'Fine', right: 'Broad', default: GENERATOR_DEFAULTS.grain.size },
      { key: 'knots', label: 'Knots', left: 'None', right: 'Many', default: GENERATOR_DEFAULTS.grain.knots },
      { key: 'wave', label: 'Flow', left: 'Calm', right: 'Lively', default: GENERATOR_DEFAULTS.grain.wave },
    ],
    presets: [
      { name: 'Timber', controls: GENERATOR_DEFAULTS.grain },
      { name: 'Reeds', controls: { size: 0, knots: 0, wave: 0.15 } },
      { name: 'Burl', controls: { size: 1, knots: 1, wave: 0.8 } },
    ],
  },
  craters: {
    controls: [
      { key: 'size', label: 'Size', left: 'Small', right: 'Large', default: GENERATOR_DEFAULTS.craters.size },
      { key: 'crowd', label: 'Crowd', left: 'Sparse', right: 'Full', default: GENERATOR_DEFAULTS.craters.crowd },
      { key: 'bowl', label: 'Bowls', left: 'Shallow', right: 'Deep', default: GENERATOR_DEFAULTS.craters.bowl },
    ],
    presets: [
      { name: 'Basins', controls: GENERATOR_DEFAULTS.craters },
      { name: 'Pits', controls: { size: 0.15, crowd: 1, bowl: 1 } },
      { name: 'Rims', controls: { size: 0.95, crowd: 0.2, bowl: 0.05 } },
    ],
  },
  dunes: {
    controls: [
      { key: 'size', label: 'Ridges', left: 'Narrow', right: 'Wide', default: GENERATOR_DEFAULTS.dunes.size },
      { key: 'wind', label: 'Wind', left: 'Calm', right: 'Strong', default: GENERATOR_DEFAULTS.dunes.wind },
      { key: 'lean', label: 'Lean', left: 'Left', right: 'Right', default: GENERATOR_DEFAULTS.dunes.lean },
    ],
    presets: [
      { name: 'Breeze', controls: GENERATOR_DEFAULTS.dunes },
      { name: 'Gust', controls: { size: 0.1, wind: 1, lean: 0.2 } },
    ],
  },
  dots: {
    controls: [
      { key: 'size', label: 'Size', left: 'Small', right: 'Large', default: RECIPE_DEFAULTS.dots.size },
      { key: 'mix', label: 'Mix', left: 'Even', right: 'Varied', default: RECIPE_DEFAULTS.dots.mix },
    ],
    presets: [
      { name: 'Growth', controls: RECIPE_DEFAULTS.dots },
      { name: 'Even', controls: { size: 0.4, mix: 0 } },
    ],
  },
  bricks: {
    controls: [
      { key: 'size', label: 'Size', left: 'Small', right: 'Large', default: RECIPE_DEFAULTS.bricks.size },
      { key: 'soft', label: 'Edges', left: 'Firm', right: 'Soft', default: RECIPE_DEFAULTS.bricks.soft },
      { key: 'mix', label: 'Mix', left: 'Even', right: 'Varied', default: RECIPE_DEFAULTS.bricks.mix },
    ],
    presets: [
      { name: 'Stagger', controls: RECIPE_DEFAULTS.bricks },
      { name: 'Cushions', controls: { size: 1, soft: 1, mix: 0.1 } },
    ],
  },
  herringbone: {
    controls: [
      { key: 'size', label: 'Size', left: 'Small', right: 'Large', default: RECIPE_DEFAULTS.herringbone.size },
      { key: 'soft', label: 'Edges', left: 'Firm', right: 'Soft', default: RECIPE_DEFAULTS.herringbone.soft },
    ],
    presets: [
      { name: 'Parquet', controls: RECIPE_DEFAULTS.herringbone },
      { name: 'Slats', controls: { size: 0.2, soft: 0.9 } },
    ],
  },
  river: {
    controls: [
      { key: 'width', label: 'Width', left: 'Thin', right: 'Thick', default: RECIPE_DEFAULTS.river.width },
      { key: 'bend', label: 'Bend', left: 'Slight', right: 'Strong', default: RECIPE_DEFAULTS.river.bend },
    ],
    presets: [
      { name: 'Meander', controls: RECIPE_DEFAULTS.river },
      { name: 'Stream', controls: { width: 0.2, bend: 0.25 } },
    ],
  },
  petals: {
    controls: [
      { key: 'size', label: 'Size', left: 'Small', right: 'Large', default: RECIPE_DEFAULTS.petals.size },
      { key: 'turn', label: 'Turn', left: 'Straight', right: 'Tilted', default: RECIPE_DEFAULTS.petals.turn },
    ],
    presets: [
      { name: 'Bloom', controls: RECIPE_DEFAULTS.petals },
      { name: 'Pinwheel', controls: { size: 0.9, turn: 0.7 } },
    ],
  },
  pebbles: {
    controls: [
      { key: 'size', label: 'Size', left: 'Small', right: 'Large', default: RECIPE_DEFAULTS.pebbles.size },
      { key: 'mix', label: 'Mix', left: 'Even', right: 'Varied', default: RECIPE_DEFAULTS.pebbles.mix },
    ],
    presets: [
      { name: 'Beach', controls: RECIPE_DEFAULTS.pebbles },
      { name: 'Gravel', controls: { size: 0.2, mix: 0.2 } },
    ],
  },
  rings: {
    controls: [
      { key: 'size', label: 'Size', left: 'Small', right: 'Large', default: RECIPE_DEFAULTS.rings.size },
      { key: 'width', label: 'Width', left: 'Thin', right: 'Thick', default: RECIPE_DEFAULTS.rings.width },
    ],
    presets: [
      { name: 'Links', controls: RECIPE_DEFAULTS.rings },
      { name: 'Loops', controls: { size: 0.9, width: 0.2 } },
    ],
  },
  blocks: {
    controls: [
      { key: 'size', label: 'Size', left: 'Small', right: 'Large', default: RECIPE_DEFAULTS.blocks.size },
      { key: 'bend', label: 'Bend', left: 'Slight', right: 'Strong', default: RECIPE_DEFAULTS.blocks.bend },
      { key: 'soft', label: 'Edges', left: 'Firm', right: 'Soft', default: RECIPE_DEFAULTS.blocks.soft },
    ],
    presets: [
      { name: 'Ripple', controls: RECIPE_DEFAULTS.blocks },
      { name: 'Pillows', controls: { size: 1, bend: 0.1, soft: 1 } },
    ],
  },
  crosses: {
    controls: [
      { key: 'size', label: 'Size', left: 'Small', right: 'Large', default: RECIPE_DEFAULTS.crosses.size },
      { key: 'turn', label: 'Turn', left: 'Straight', right: 'Tilted', default: RECIPE_DEFAULTS.crosses.turn },
      { key: 'width', label: 'Width', left: 'Thin', right: 'Thick', default: RECIPE_DEFAULTS.crosses.width },
    ],
    presets: [
      { name: 'Tilt', controls: RECIPE_DEFAULTS.crosses },
      { name: 'Plus', controls: { size: 0.5, turn: 0, width: 0.8 } },
    ],
  },
}

export const NEW_FAMILIES: FamilyDef[] = NEW_FAMILY_IDS.map(id => {
  const [name, blurb, organic] = NEW_FAMILY_COPY[id]
  return { id, name, blurb, organic, ...PATTERN_CONTROLS[id] }
})

export const PICKER_FAMILIES = [...FAMILIES, ...NEW_FAMILIES.filter(f => f.id !== 'crosses')]

const custom: FamilyDef = {
  id: 'custom', name: 'Your own pattern', blurb: 'A repeat made from simple shapes.', organic: false, controls: [], presets: [],
}

const drawn: FamilyDef = {
  id: 'drawn', name: 'Your drawing', blurb: 'A relief traced by hand.', organic: false, controls: [], presets: [],
}

export function defaultFrame(id: FamilyId) {
  return id === 'drawn' || id === 'custom' || isNewFamily(id) ? 0 : MOULD.borderMm
}

export function selectFamily(
  shape: ShapeSpec,
  primary: FamilyId,
  frameTouched = shape.borderMm !== undefined && shape.borderMm !== defaultFrame(shape.primary),
): Partial<ShapeSpec> {
  const next: Partial<ShapeSpec> = { primary, secondary: shape.secondary === primary || shape.secondary === 'drawn' ? null : shape.secondary }
  if (primary === 'custom' || shape.secondary === 'custom') next.secondary = null
  if (shape.recipe && primary !== 'custom') next.recipe = undefined
  if (shape.drawing && primary !== 'drawn') next.drawing = undefined
  if (!frameTouched && primary !== shape.primary && (defaultFrame(primary) === 0 || defaultFrame(shape.primary) === 0)) {
    next.borderMm = defaultFrame(primary)
  }
  return next
}

const BY_ID: Record<FamilyId, FamilyDef> = [...FAMILIES, ...NEW_FAMILIES, drawn, custom].reduce(
  (acc, f) => {
    acc[f.id] = f
    return acc
  },
  {} as Record<FamilyId, FamilyDef>,
)

export function getFamily(id: FamilyId): FamilyDef {
  return BY_ID[id] ?? BY_ID.fluted
}

export function defaultControls(id: FamilyId): Record<string, number> {
  const family = getFamily(id)
  const out: Record<string, number> = { ...family.defaults }
  for (const c of family.controls) out[c.key] = c.default
  return out
}

/** A calm, pleasing starting tile: upright reeded flutes, medium depth, slightly soft. */
export function defaultDesignShape(): TileDesign['shape'] {
  return {
    reliefVersion: 5,
    borderMm: MOULD.borderMm,
    primary: 'fluted',
    secondary: null,
    blend: 0.5,
    blendMode: 'fade',
    controls: { fluted: defaultControls('fluted') },
    depth: 0.6,
    softness: 0.35,
    seed: 1,
  }
}

/** Defaults that changed with version 4. Older links leave untouched controls out, so they still need these. */
const OLD_DEFAULTS: Partial<Record<FamilyId, Record<string, number>>> = {
  coffer: { pockets: 0.4 },
  arc: { ridge: 0.5 },
  quarter: { motifSize: 0.32 },
}

/** Control values for a family with every key present and clamped to 0..1 (missing keys take defaults). */
export function controlsFor(shape: ShapeSpec, id: FamilyId): Record<string, number> {
  const given = shape.controls?.[id] ?? {}
  const family = getFamily(id)
  const out: Record<string, number> = {}
  for (const [key, fallback] of Object.entries(family.defaults ?? {})) {
    const value = given[key]
    out[key] = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback
  }
  for (const c of family.controls) {
    const v = given[c.key]
    out[c.key] = typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v))
      : (shape.reliefVersion === undefined && OLD_DEFAULTS[id]?.[c.key]) || c.default
  }
  return out
}
