/**
 * Wall plate: the one format the compositing engine reads, for ready-made rooms and for the visitor's own photo.
 * Layer order on screen, bottom to top:
 *   1. background photo
 *   2. live 3D tiles, rendered with a camera solved from the four wall corners and the wall size, shaded in relief by
 *      the light direction, then lit with the photo's own light (white point near the wall, colour temperature, the
 *      light layer or a measured wall light map); tile shadows also darken the photo's wall in the joints
 *   3. foreground: the background photo again, wherever the foreground mask is white
 *   4. the "VISUALISATION STUDY" tag (drawn by the engine, never baked into a plate)
 * Ready rooms live in public/tile-designer/rooms/. A visitor plate is built in the browser and never uploaded.
 */

/** Pixel position in the background image, at the size given by `image`. (0, 0) is the top-left pixel corner. */
export type PlatePoint = [x: number, y: number]

export type WallPlate = {
  format: 'numu-wall-plate'
  version: 1
  /** Lowercase, a to z and hyphens. Ready rooms: lobby, restaurant, bedroom, living, workplace. Visitor: "visitor". */
  id: string
  name: string
  /** One short neutral line. No claims about sound, fire or performance. */
  mood?: string
  kind: 'room' | 'visitor'
  provenance?: { source: 'photograph' | 'generated' | 'render'; credit?: string; licence?: string; notes?: string }
  /** Size of the full background image in pixels. Every point and every layer refers to this framing. */
  image: { width: number; height: number }
  /** Background photo. `srcSmall` is the phone version, same framing. Paths are public URLs; a visitor plate uses blob: URLs. */
  background: { src: string; srcSmall?: string }
  wall: {
    /** Corners of the tiled area on the wall plane, in order top-left, top-right, bottom-right, bottom-left as seen in the photo. May lie outside the image. */
    corners: [PlatePoint, PlatePoint, PlatePoint, PlatePoint]
    /** Real size of that rectangle in metres. */
    widthM: number
    heightM: number
    /** Optional (v1.1): the bare wall's own colour under neutral white light, sRGB 0 to 255. Rooms without it are taken
     *  to be warm white plaster, so the colour the wall shows in the photo is read as the colour of the light. */
    paint?: [r: number, g: number, b: number]
  }
  /** Things in front of the wall (sofa, plant, lamp). Greyscale, same framing: white = in front of the tiles, black = behind. Soft edges allowed. */
  foreground?: { src: string }
  light: {
    /** Brightness of the bare wall, greyscale, same framing. Only the area inside the corners is used; the engine divides by its mean there. */
    layer?: { src: string }
    /** Direction the light comes from, in the wall plane: 0 = from the right, 90 = from above, 180 = from the left, 270 = from below. */
    azimuthDeg: number
    /** Angle above the wall surface: 5 to 20 grazing, 90 straight on. */
    elevationDeg: number
    /** Colour temperature of the key light in kelvin, 1800 to 10000. */
    colourK: number
    /** Key light strength, 1 = normal. 0.4 to 2. */
    intensity: number
    /** Soft fill, 0 to 1. */
    ambient: number
    /** Optional (v1.1): greyscale, same framing. Fraction of the key light reaching each wall point, read as a plain
     *  fraction (no gamma): 255 in a sun shaft or lamp pool, 0 in shade, soft penumbras. The relief rakes only where it
     *  is above 0; elsewhere the tiles take the soft fill only. */
    sun?: { src: string }
    /** Optional (v1.1): RGB, same framing, any size (a quarter is plenty). The colour of the light on the wall. Only its
     *  hue and saturation are used (each pixel is divided by its own luminance), so its exposure does not matter;
     *  brightness still comes from `layer`. Keep it unclipped. */
    tint?: { src: string }
  }
  /** Optional camera hint. Without it the engine estimates the focal length from the corners. */
  camera?: { verticalFovDeg?: number }
  /** Optional photo matching. Without it the engine measures grain and softness from the photo. */
  look?: { grain?: number; blurPx?: number }
}

/** public/tile-designer/rooms/index.json. Small, loaded with the page; a plate's images load only when it is selected. */
export type PlateIndex = {
  format: 'numu-wall-plate-index'
  version: 1
  rooms: PlateIndexRoom[]
}
/** `platePhone` (optional) is a separate crop for screens narrower than 700 px. `variants` (optional) are lighting choices such as Day and Evening; the entry's own `plate` is the first one. */
export type PlateVariant = { id: string; name: string; thumb?: string; plate: string; platePhone?: string }
export type PlateIndexRoom = { id: string; name: string; mood?: string; thumb: string; plate: string; platePhone?: string; variants?: PlateVariant[] }

const isNum = (v: unknown, min = -Infinity, max = Infinity): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const isPt = (v: unknown): v is PlatePoint => Array.isArray(v) && v.length === 2 && isNum(v[0], -1e5, 1e5) && isNum(v[1], -1e5, 1e5)
const isPath = (v: unknown) => typeof v === 'string' && /^(\/tile-designer\/rooms\/[a-z0-9\-\/]+\.(jpg|jpeg|webp|png|avif)|blob:.+)$/.test(v)

/** Returns a list of problems; empty means the plate can be used. */
export function checkPlate(p: unknown): string[] {
  const e: string[] = []
  const r = (p ?? {}) as Partial<WallPlate>
  if (r.format !== 'numu-wall-plate' || r.version !== 1) e.push('format/version')
  if (typeof r.id !== 'string' || !/^[a-z][a-z-]{1,30}$/.test(r.id)) e.push('id')
  if (typeof r.name !== 'string' || !r.name || r.name.includes('\u2014')) e.push('name')
  if (!r.image || !isNum(r.image.width, 64, 10000) || !isNum(r.image.height, 64, 10000)) e.push('image')
  if (!r.background || !isPath(r.background.src) || (r.background.srcSmall != null && !isPath(r.background.srcSmall))) e.push('background')
  const w = r.wall
  if (!w || !Array.isArray(w.corners) || w.corners.length !== 4 || !w.corners.every(isPt)) e.push('wall.corners')
  if (!w || !isNum(w.widthM, 0.5, 30) || !isNum(w.heightM, 0.5, 12)) e.push('wall size')
  if (r.foreground != null && !isPath(r.foreground.src)) e.push('foreground')
  const l = r.light
  if (!l || !isNum(l.azimuthDeg, 0, 360) || !isNum(l.elevationDeg, 2, 90) || !isNum(l.colourK, 1800, 10000) || !isNum(l.intensity, 0.4, 2) || !isNum(l.ambient, 0, 1)) e.push('light')
  if (l?.layer != null && !isPath(l.layer.src)) e.push('light.layer')
  if (l?.sun != null && !isPath(l.sun.src)) e.push('light.sun')
  if (l?.tint != null && !isPath(l.tint.src)) e.push('light.tint')
  if (w?.paint != null && !(Array.isArray(w.paint) && w.paint.length === 3 && w.paint.every(v => isNum(v, 1, 255)))) e.push('wall.paint')
  if (r.camera?.verticalFovDeg != null && !isNum(r.camera.verticalFovDeg, 15, 100)) e.push('camera')
  return e
}

/** Approximate sRGB colour of a black body at `k` kelvin (Tanner Helland fit), as 0..1 RGB. */
export function kelvinToRgb(k: number): [number, number, number] {
  const t = Math.min(400, Math.max(10, k / 100))
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592)
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492)
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307
  const c = (v: number) => Math.min(1, Math.max(0, v / 255))
  return [c(r), c(g), c(b)]
}
