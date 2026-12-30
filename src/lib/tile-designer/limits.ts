import type { ShapeSpec } from './types'

/**
 * Mould limits, agreed with Andy on 23 Dec 2026. Enforced silently by the geometry, never shown to the visitor.
 * Numbers only travel inside the brief email so the team can quote.
 */
export const MOULD = {
  /** Minimum radius on any crest, valley or pocket edge. */
  minRadiusMm: 6,
  /** Minimum radius where relief meets the flat border, and on the tile's outer corners. */
  edgeRadiusMm: 12,
  /** Narrowest rib, wall or ridge. */
  minFeatureMm: 15,
  /** Minimum draft on every wall, measured from the pull direction. */
  minDraftDeg: 6,
  /** Maximum relief above the flat base. */
  maxDepthMm: 25,
  /** Relief may not exceed this fraction of the width of the feature it sits on. */
  maxDepthToWidth: 0.5,
  /** Default and maximum plain frame. */
  borderMm: 12,
} as const

export function clampBorderMm(value: number = MOULD.borderMm): number {
  return Number.isFinite(value) ? Math.min(MOULD.borderMm, Math.max(0, value)) : MOULD.borderMm
}

export function shapeBorderMm(shape: ShapeSpec): number {
  return shape.primary === 'drawn' && shape.borderMm === undefined ? 0 : clampBorderMm(shape.borderMm)
}

export function clampJointMm(value: number): number {
  return Number.isFinite(value) ? Math.min(SIZE.jointMaxMm, Math.max(SIZE.jointMinMm, value)) : SIZE.jointMinMm
}

export const SIZE = {
  minMm: 200,
  maxMm: 600,
  stepMm: 50,
  jointMinMm: 0,
  jointMaxMm: 40,
} as const

/** Visitor-facing size choices. Free combinations within SIZE are also valid. */
export const SIZE_PRESETS: { outline: 'square' | 'rectangle' | 'hexagon'; widthMm: number; heightMm: number; label: string }[] = [
  { outline: 'square', widthMm: 300, heightMm: 300, label: '300 × 300' },
  { outline: 'square', widthMm: 400, heightMm: 400, label: '400 × 400' },
  { outline: 'square', widthMm: 600, heightMm: 600, label: '600 × 600' },
  { outline: 'rectangle', widthMm: 600, heightMm: 300, label: '600 × 300' },
  { outline: 'rectangle', widthMm: 600, heightMm: 200, label: '600 × 200' },
  { outline: 'hexagon', widthMm: 300, heightMm: 300, label: 'Hexagon 300' },
  { outline: 'hexagon', widthMm: 400, heightMm: 400, label: 'Hexagon 400' },
]

export const FRAME_FADE_MM = 6.5
