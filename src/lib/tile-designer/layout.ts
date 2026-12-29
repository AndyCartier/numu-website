/** Whole tiles centred on the wall. Coordinates are mm from its bottom-left corner. */
import { normSize, outlineSignedDistance, tileBounds } from './outline'
import { clampJointMm, SIZE } from './limits'
import type { SizeSpec, WallCell, WallFit, WallLayout } from './types'

export function tileCentreKey(col: number, row: number): string {
  return `${col},${row}`
}

const HEX_STEP = Math.sqrt(3) / 2

/** The plain wall (the Wall view, and the stand-in render in the brief), width and height in mm. */
export const PLAIN_WALL_MM: readonly [number, number] = [2400, 1600]

/** Single specimen for the card and swatches. */
export function layoutOne(widthMm: number, heightMm: number): WallLayout {
  return { wallWidthMm: widthMm, wallHeightMm: heightMm, cols: 1, rows: 1, cells: [{ col: 0, row: 0, x: widthMm / 2, y: heightMm / 2 }] }
}

const spanMm = (n: number) => Number.isFinite(n) ? Math.max(0, n) : 0
const wholeSteps = (span: number, step: number) => Math.floor(span / step + 1e-10)

/** Extra pitches beyond the first tile. Odd hex columns start half a pitch higher. */
function fieldSize(size: SizeSpec, W: number, H: number, gap: number) {
  const { widthMm: w, heightMm: h } = tileBounds(size)
  const hex = size.outline === 'hexagon'
  const step = hex ? HEX_STEP : 1
  if (W < w || H < h) return { cols: 0, rows: 0, tileCount: 0, xSteps: 0, ySteps: 0, short: false }
  let cols = 1 + wholeSteps(W - w, step * (size.widthMm + gap))
  const rows = 1 + wholeSteps(H - h, h + gap)
  const short = hex && wholeSteps(H - h, (h + gap) / 2) === 2 * (rows - 1)
  // In a single low row only even columns fit. Drop any empty trailing column.
  if (short && rows === 1 && cols % 2 === 0) cols--
  const tileCount = cols * rows - (short ? Math.floor(cols / 2) : 0)
  const xSteps = (cols - 1) * step
  const ySteps = rows - 1 + (hex && cols > 1 && !short ? 0.5 : 0)
  return { cols, rows, tileCount, xSteps, ySteps, short }
}

function measure(size: SizeSpec, W: number, H: number, jointMm: number, mode: WallFit['mode']) {
  const { widthMm: w, heightMm: h } = tileBounds(size)
  const gap = mode === 'fit' ? 0 : clampJointMm(jointMm)
  const field = fieldSize(size, W, H, gap)
  const { xSteps, ySteps, tileCount } = field
  const maxGap = (space: number, steps: number, pitch: number) => steps ? space / steps - pitch : SIZE.jointMaxMm
  const joint = mode === 'margin' ? gap : tileCount <= 1 ? 0 : clampJointMm(Math.min(
    maxGap(W - w, xSteps, size.widthMm), maxGap(H - h, ySteps, h),
  ))
  const left = Math.max(0, W - (tileCount ? w + xSteps * (size.widthMm + joint) : 0)) / 2
  const top = Math.max(0, H - (tileCount ? h + ySteps * (h + joint) : 0)) / 2
  const area = size.widthMm * h * (size.outline === 'hexagon' ? HEX_STEP : 1)
  return {
    ...field, mode, none: !tileCount, jointMm: joint, tiledAreaM2: tileCount * area / 1e6,
    marginsMm: { left, right: left, top, bottom: top },
  }
}

export function layoutWall(size: SizeSpec, wallWidthMm: number, wallHeightMm: number, jointMm: number): WallLayout {
  const s = normSize(size)
  const W = spanMm(wallWidthMm), H = spanMm(wallHeightMm)
  const { cols, rows, short, marginsMm, jointMm: gap } = measure(s, W, H, jointMm, 'margin')
  const { widthMm: w, heightMm: h } = tileBounds(s)
  const hex = s.outline === 'hexagon'
  const dx = (s.widthMm + gap) * (hex ? HEX_STEP : 1)
  const cells: WallCell[] = []
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const up = hex && col % 2 === 1
      if (up && short && row === rows - 1) continue
      const x = marginsMm.left + w / 2 + col * dx
      const y = marginsMm.bottom + h / 2 + (row + (up ? 0.5 : 0)) * (h + gap)
      cells.push({ col, row, x, y })
    }
  }
  return { wallWidthMm: W, wallHeightMm: H, cells, cols, rows, ...(hex && { raised: 1 as const }) }
}

const mod2 = (n: number) => ((n % 2) + 2) % 2

/**
 * The tile nearest the middle of the wall: the origin of the hand-set keys. Nearest centre in mm, which on a
 * square, rectangle or hexagon grid is the tile that covers the middle. A tie (the middle on a joint) goes to
 * the lower column, then the lower row, so the choice never depends on the order of the cells.
 */
export function wallAnchor(layout: WallLayout): WallCell | null {
  const cx = layout.wallWidthMm / 2
  const cy = layout.wallHeightMm / 2
  let best: WallCell | null = null
  let bestD = Infinity
  for (const c of layout.cells) {
    const d = (c.x - cx) ** 2 + (c.y - cy) ** 2
    const tie = best !== null && Math.abs(d - bestD) <= 1e-6
    if ((!tie && d < bestD) || (tie && best !== null && (c.col < best.col || (c.col === best.col && c.row < best.row)))) {
      best = c
      bestD = Math.min(d, bestD)
    }
  }
  return best
}

export type HandMap = {
  /** The tile nearest the middle of the wall, hand key "0,0". */
  anchor: WallCell
  /** "col,row" of this layout to its hand key "dc,dr". Works for any col and row, on the wall or not. */
  handKey: (col: number, row: number) => string
  /** A hand key "dc,dr" to "col,row" of this layout (the tile may lie off this wall), or null when malformed. */
  cellKey: (handKey: string) => string | null
}

/**
 * Hand-set tiles are stored as "dc,dr": columns and rows away from the tile nearest the middle of the wall
 * (wallAnchor). Each wall size has its own anchor, so a cluster set in the middle of the lobby stays in the
 * middle of a narrower room or the plain wall; tiles that fall off a smaller wall simply are not shown.
 *
 * Squares and rectangles: dc, dr are plain column and row steps.
 * Hexagons: columns are staggered by half a row, and which columns sit higher depends on the wall. dr is
 * therefore counted as if the anchor column sat low: for an odd dc, "dc,0" is the tile half a row ABOVE the
 * anchor's row and "dc,-1" the one half a row below. A key then always means the same step in mm from the
 * anchor (a lattice step), so neighbours stay neighbours on every wall, whichever columns are raised there.
 */
export function handMap(layout: WallLayout): HandMap | null {
  const anchor = wallAnchor(layout)
  if (!anchor) return null
  const hex = layout.raised !== undefined
  // Half a row up for the raised columns, in half-row units.
  const up = (col: number) => (hex && mod2(col) === layout.raised ? 1 : 0)
  const a = anchor
  return {
    anchor,
    handKey: (col, row) => {
      const dc = col - a.col
      if (!hex) return `${dc},${row - a.row}`
      const dh = 2 * (row - a.row) + up(col) - up(a.col)
      return `${dc},${(dh - mod2(dc)) / 2}`
    },
    cellKey: (key) => {
      const m = /^(-?\d+),(-?\d+)$/.exec(key)
      if (!m) return null
      const dc = Number(m[1])
      const dr = Number(m[2])
      const col = a.col + dc
      if (!hex) return `${col},${a.row + dr}`
      const h = 2 * a.row + up(a.col) + 2 * dr + mod2(dc)
      return `${col},${(h - up(col)) / 2}`
    },
  }
}

export function cellAtPoint(layout: WallLayout, size: SizeSpec, xMm: number, yMm: number): WallCell | null {
  if (!(xMm >= 0 && yMm >= 0 && xMm <= layout.wallWidthMm && yMm <= layout.wallHeightMm)) return null
  const sd = outlineSignedDistance(size)
  for (const cell of layout.cells) {
    if (sd(xMm - cell.x, yMm - cell.y) <= 1e-8) return cell
  }
  return null
}

/** Fit maximises count first, then expands the common gap without losing a tile. */
export function fitWall(size: SizeSpec, wallWidthMm: number, wallHeightMm: number, jointMm: number, mode: WallFit['mode'] = 'margin'): WallFit {
  const W = spanMm(wallWidthMm), H = spanMm(wallHeightMm)
  const { outline } = size
  const { none, cols, rows, tileCount, tiledAreaM2, marginsMm, jointMm: joint } = measure(normSize(size), W, H, jointMm, mode)
  const suggestedSizes: SizeSpec[] = []
  for (let widthMm: number = SIZE.minMm; widthMm <= SIZE.maxMm; widthMm += SIZE.stepMm) {
    for (let heightMm: number = SIZE.minMm; heightMm <= SIZE.maxMm; heightMm += SIZE.stepMm) {
      if (outline !== 'rectangle' && heightMm !== widthMm) continue
      const candidate = { outline, widthMm, heightMm }
      const m = measure(candidate, W, H, joint, 'margin')
      if (!m.none && m.marginsMm.left < 1e-7 && m.marginsMm.top < 1e-7) suggestedSizes.push(candidate)
    }
  }
  return { mode, none, cols, rows, tileCount, tiledAreaM2, marginsMm, jointMm: joint, suggestedSizes }
}
