import { tileBounds } from '@/lib/tile-designer/outline'
import { wallAnchor } from '@/lib/tile-designer/layout'
import type { WallPlate } from '@/lib/tile-designer/plate'
import type { SizeSpec, WallLayout } from '@/lib/tile-designer/types'
import type { StagePose } from '../TileCloseUp'
import { RESTING_LIGHT } from '../intro/curves'

const smooth = (n: number) => {
  const t = Math.max(0, Math.min(1, n))
  return t * t * (3 - 2 * t)
}
function between(a: StagePose, b: StagePose, t: number): StagePose {
  const mix = (x: number, y: number) => x + (y - x) * t
  return {
    pitch: mix(a.pitch, b.pitch), yaw: mix(a.yaw, b.yaw), roll: mix(a.roll, b.roll),
    focusX: mix(a.focusX, b.focusX), focusY: mix(a.focusY, b.focusY), zoom: a.zoom * (b.zoom / a.zoom) ** t,
    azimuthDeg: mix(a.azimuthDeg, b.azimuthDeg), elevationDeg: mix(a.elevationDeg, b.elevationDeg),
  }
}

export type Scene = { size: SizeSpec; layout: WallLayout; plate: WallPlate | null }

export function framing({ size, layout, plate }: Scene, width: number, height: number, controls: number, rtl: boolean) {
  const { widthMm: w, heightMm: h } = tileBounds(size)
  const extent = Math.max(w * height / width, h)
  const free = width - controls
  const centre = (rtl ? 1 : -1) * controls / 2
  const unit = Math.min(free / w, height / h)
  const whole: StagePose = {
    pitch: -0.43, yaw: -0.08, roll: 0.06, zoom: 0.78 * unit * extent / height,
    focusX: 0, focusY: -0.035, ...RESTING_LIGHT,
  }
  // The first frame sits a little up and to the side, clear of the label in the corner.
  const first = { ...whole, zoom: whole.zoom * 0.9, focusX: -0.03, focusY: -0.085 }
  // Close enough to read the height, far enough to keep the lower edge and a corner of the tile in the picture.
  const relief = { ...whole, pitch: -0.85, yaw: 0.12, roll: -0.13, zoom: whole.zoom * 1.5, focusX: 0.1, focusY: -0.16,
    azimuthDeg: 173, elevationDeg: 11 }
  // Follow the lower right corner. A flat-top hexagon meets the lower edge a
  // quarter-width from centre. Keep the same physical strip in view at every size,
  // wide enough to read as the corner of a tile.
  const strip = Math.min(200, Math.min(w, h) * 0.64)
  const corner = {
    pitch: -0.31, yaw: -0.09, roll: 0.1, zoom: Math.min(free, height) * extent / (strip * height),
    focusX: (size.outline === 'hexagon' ? 0.25 : 0.5) - 0.24 * strip / w, focusY: -0.5 + 0.25 * strip / h,
    azimuthDeg: 142, elevationDeg: 19,
  }
  const finish = { ...whole, pitch: -0.32, yaw: 0.04, roll: -0.04, zoom: whole.zoom * 1.9,
    azimuthDeg: 152, elevationDeg: 22 }
  const front = { ...whole, pitch: 0, yaw: 0, roll: 0, focusY: 0, elevationDeg: 28 }
  const anchor = wallAnchor(layout)
  const wallScale = Math.min(free * 0.92 / layout.wallWidthMm, height * 0.74 / layout.wallHeightMm)
  const dx = anchor ? (layout.wallWidthMm / 2 - anchor.x) * wallScale : 0
  const dy = anchor ? (anchor.y - layout.wallHeightMm / 2) * wallScale : 0
  // PlateView covers the viewport. Estimate the projected pitch from the two
  // horizontal edges of the photographed wall, before the zoom control.
  const corners = plate?.wall.corners
  const roomScale = plate && corners
    ? (corners[1][0] - corners[0][0] + corners[2][0] - corners[3][0]) / (2000 * plate.wall.widthM)
      * Math.max(width / plate.image.width, height / plate.image.height)
    : wallScale

  /** out: the camera's own zoom. Under 1 it steps back from the chapter's frame, over 1 it moves in. keepPhoto: the visitor's wall stays through Send. */
  return (position: number, out = 1, keepPhoto = false) => {
    let pose: StagePose
    let wall = 0, wallTransform = 'none', room = 0, roomZoom = 1
    if (position <= 2) {
      pose = position <= 1 ? between(first, relief, smooth(position)) : between(relief, corner, smooth(position - 1))
    } else {
      const inRoom = position > 4
      const t = inRoom ? smooth(position - 4) : smooth(1 - Math.abs(position - 3))
      const scale = inRoom ? roomScale : wallScale
      const fade = smooth((t - 0.42) / 0.32)
      const end = { ...front, zoom: scale * extent / height }
      const start = position < 3 ? corner : finish
      pose = between(start, end, smooth(t / 0.6))
      // Match the projected size of a single tile across the dissolve. Move
      // the anchor back to its actual cell as the rest of the wall comes in.
      pose.zoom = start.zoom * (end.zoom / start.zoom) ** t
      const zoom = Math.max(1, pose.zoom / end.zoom)
      if (inRoom) {
        room = fade
        roomZoom = zoom
      } else {
        wall = fade
        const follow = (1 - smooth((t - 0.7) / 0.3)) * zoom
        wallTransform = `translate(${dx * follow}px, ${dy * follow}px) scale(${zoom})`
      }
    }
    // Stepping back also moves from the detail to the middle of the tile, so the whole of it comes into view.
    const fit = Math.min(1, first.zoom / pose.zoom)
    if (out < 1) {
      const t = fit < 1 ? Math.min(1, Math.log(out) / Math.log(fit)) : 1
      pose.focusX += (first.focusX - pose.focusX) * t
      pose.focusY += (first.focusY - pose.focusY) * t
    }
    pose.zoom *= out
    // Offset the camera target on the rotated face so the subject sits in
    // the open part of the full-bleed canvas, including on narrow desktops.
    const shift = -centre * extent / (height * pose.zoom)
    pose.focusX += shift * Math.cos(pose.roll) / w
    pose.focusY -= shift * Math.sin(pose.roll) / h
    // Fully there for as long as Your wall is the chapter in the index (position 5.5 to 6.5).
    const photo = position <= 6.5 || keepPhoto ? smooth((position - 5.05) / 0.45) : 1 - smooth((position - 6.5) / 0.45)
    return { pose, fit, wall, wallTransform, room, roomZoom, photo }
  }
}
