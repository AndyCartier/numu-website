/**
 * Tile designer: shared contract. Every module of the tile designer imports its types from here.
 * Change this file only by agreement: geometry, rendering, photo mode, the brief and the UI all depend on it.
 *
 * Units: millimetres everywhere in the data model. Three.js scenes use metres (mm / 1000).
 * Visitor-facing controls are normalised 0..1 and carry feel words, never numbers.
 */

import type { LinkView } from './linkView'
import type { Recipe } from './builder'
import type { NewFamilyId } from './patterns/ids'

export type FamilyId = 'pillow' | 'fluted' | 'terrace' | 'cell' | 'coffer' | 'arc' | 'voronoi' | 'quarter' | 'drawn' | 'custom' | NewFamilyId
export type OutlineId = 'square' | 'rectangle' | 'hexagon'
export type FinishId = 'ivory' | 'rust' | 'dark'
export type ArrangementMode = 'single' | 'checker' | 'scatter' | 'drift'
export type RoomId = 'lobby' | 'restaurant' | 'bedroom' | 'living' | 'workplace'

/** One visitor-facing control of a family. Value is 0..1; `left` and `right` are the feel words at each end. */
export type ControlDef = { key: string; label: string; left: string; right: string; default: number }

export type FamilyDef = {
  id: FamilyId
  name: string
  /** One short line, for the family picker. */
  blurb: string
  /** Two to four controls. */
  controls: ControlDef[]
  /** Default parameters for families without sliders yet. */
  defaults?: Readonly<Record<string, number>>
  /** Three presets, each a full set of control values. */
  presets: { name: string; controls: Record<string, number> }[]
  /** True for families where a "vary" button (new seed) makes sense. */
  organic: boolean
}

export type DrawStroke = {
  mode: 'raise' | 'carve' | 'erase'
  profile: 'dome' | 'plateau' | 'groove'
  widthMm: number
  height: number
  soft: number
  /** Millimetres from the centre, on a 2 mm grid. */
  pts: [number, number][]
}

export type Drawing = {
  symmetry: 'none' | 'mirror' | 'four' | 'six'
  wrap: boolean
  base: number
  strokes: DrawStroke[]
}

export type ShapeSpec = {
  drawing?: Drawing
  recipe?: Recipe
  reliefVersion?: 4 | 5
  /** Omitted by older geometry callers, which use the default frame. */
  borderMm?: number
  primary: FamilyId
  /** Optional second family to blend with. null = single family. */
  secondary: FamilyId | null
  /** 0 = all primary, 1 = all secondary. */
  blend: number
  /** fade: one family flows into the other across the tile. layer: the second sits over the first. */
  blendMode: 'fade' | 'layer'
  /** Normalised control values per family, keyed by ControlDef.key. */
  controls: Partial<Record<FamilyId, Record<string, number>>>
  /** Whisper (0) to Bold (1). Bold = the deepest the mould allows for this design. */
  depth: number
  /** Crisp (0) to Soft (1). Crisp is still never sharper than the mould minimum. */
  softness: number
  /** Seed for organic variation. */
  seed: number
}

/** Hexagon: widthMm is the size across flats, pointy-top is not used (flat-top rows). heightMm is ignored for hexagons. */
export type SizeSpec = { outline: OutlineId; widthMm: number; heightMm: number }

export type FinishMix = Record<FinishId, number>

export type WallSpec = {
  arrangement: ArrangementMode
  /** Used by 'single'. */
  finish: FinishId
  /** Used by 'checker'. */
  checker: [FinishId, FinishId]
  /** Used by 'scatter': relative amounts, any scale. */
  mix: FinishMix
  /** Used by 'drift'. */
  driftDirection: 'horizontal' | 'vertical' | 'diagonal'
  /** New value = new deal for scatter (Shuffle button). */
  shuffleSeed: number
  /** Joint between tiles, 0..40 mm. Shown to the visitor as a plain size choice. */
  jointMm: number
  /**
   * Hand-placed finishes from tapping a tile. Key = "dc,dr", columns and rows away from the tile nearest the
   * middle of the wall (layout.ts handMap), so the same key lands in the same place on every wall size.
   * Never a "col,row" of one layout: use handMap to convert.
   */
  overrides: Record<string, FinishId>
}

/** v 3 adds the frame and wider joints. Since v 2, overrides are keyed from the middle of the wall. v 1 (old links) keyed them by "col,row". */
export type TileDesign = { v: 3; shape: ShapeSpec & { borderMm: number }; size: SizeSpec; wall: WallSpec }

/** Height above the flat base, sampled on a regular grid over the tile's bounding box. */
export type Heightfield = {
  nx: number
  ny: number
  /** Grid spacing in mm. */
  cellMm: number
  widthMm: number
  heightMm: number
  /** Row-major, length nx * ny, relief height in mm (0 = flat base face). Outside the outline = 0. */
  data: Float32Array
  /** 1 inside the tile outline, 0 outside. */
  mask: Uint8Array
  /** Samples beyond a flush outline, for edge interpolation and seam measurements. */
  continuation?: { pad: number; data: Float32Array; partialBorderMm?: number }
  /** Allowed orientation step for a single Quarter relief. */
  turnDeg?: 90 | 180
}

/** Internal check of the design against the mould limits. Goes into the brief, never shown to the visitor. */
export type MouldReport = {
  ok: boolean
  maxDepthMm: number
  minConvexRadiusMm: number
  minConcaveRadiusMm: number
  minFeatureMm: number
  minDraftDeg: number
  edgeRadiusMm: number
  notes: string[]
}

/** One tile position on a wall. x, y = tile centre in mm from the wall's bottom-left corner. */
export type WallCell = { col: number; row: number; x: number; y: number; turns?: number }

export type WallFit = {
  mode: 'margin' | 'fit'
  none: boolean
  marginsMm: { left: number; right: number; top: number; bottom: number }
  cols: number
  rows: number
  tileCount: number
  tiledAreaM2: number
  jointMm: number
  suggestedSizes: SizeSpec[]
}

export type WallLayout = {
  wallWidthMm: number
  wallHeightMm: number
  cells: WallCell[]
  cols: number
  rows: number
  /** Hexagons only: the parity (0 even, 1 odd) of the columns that sit half a row higher. Absent for grids. */
  raised?: 0 | 1
}

/**
 * Light falling on the wall.
 * azimuthDeg: direction the light comes FROM, measured in the wall plane. 0 = from the right, 90 = from above, 180 = from the left, 270 = from below.
 * elevationDeg: angle above the wall surface. 5 to 20 = grazing (strong relief), 90 = straight on (flat look).
 */
export type LightSpec = {
  azimuthDeg: number
  elevationDeg: number
  color: string
  intensity: number
  ambient: number
  ambientColor: string
}

export type RoomDef = {
  id: RoomId
  name: string
  /** One short line of mood, no performance claims. */
  mood: string
  light: LightSpec
  /** Optional photographic plate (public path) with an empty wall, plus its wall quad in plate pixels (TL, TR, BR, BL). Absent = 3D room. */
  plate?: { src: string; emptyWallSrc?: string; quad: [number, number][]; wallWidthMm: number; wallHeightMm: number }
  /** Wall size used for the 3D room when there is no plate. */
  wallWidthMm: number
  wallHeightMm: number
}

/** What the browser sends to /api/tile-brief. */
export type TileBriefPayload = {
  name: string
  email: string
  company?: string
  phone?: string
  projectType: string
  location: string
  wallSize: string
  timing: string
  message?: string
  /** Honeypot. Must be empty. */
  website?: string
  design: TileDesign
  designLink: string
  /** The wall, fit, room and light for the link (linkView.ts). The server checks it. */
  view?: LinkView
  mould: MouldReport
  /** Finish of each tile on the wall shown, "col,row" -> finish, plus counts. */
  finishMap: { cols: number; rows: number; cells: Record<string, FinishId>; counts: FinishMix }
  /** JPEG data URLs, already stamped VISUALISATION STUDY, compressed in the browser. */
  images: { tile: string; room: string; photo?: string }
  attachPhoto: boolean
  termsAccepted: boolean
  /** Version of the design terms the visitor ticked (designTerms.ts). Required. */
  designTerms: string
  /** Separate, optional: NUMU may show the design publicly, credited to the visitor's name. */
  mayShow: boolean
  /** The wall typed in the Size step, [width, height] in mm. Left out when the visitor did not change it. */
  wallMm?: readonly [number, number]
}

export const VISUALISATION_TAG = 'VISUALISATION STUDY'
