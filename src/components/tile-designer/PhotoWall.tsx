'use client'

import { useTileTracker } from './TileAnalytics'
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { createPortal } from 'react-dom'
import type * as THREE from 'three'
import type { FinishId, WallLayout } from '@/lib/tile-designer/types'
import type { WallPlate } from '@/lib/tile-designer/plate'
import { applyH, borderEdges, focalFromQuad, invert3, isValidQuad, PHONE_FOCAL, rectifiedAspect, repairOpenEdges, unitToQuad, type Pt } from './photo/homography'
import { suggestWalls } from './photo/suggest'
import { wallLightMap } from './photo/photoStats'
import { estimateColourK, rectify, type Rectified } from './photo/lightEstimate'
import { OVERHEAD, photoLight } from '@/lib/tile-designer/photoLight'
import { Reset, roomy } from './Options'
import { initialMeasurement, photoSize, limits, widthFromMark, type Measurement } from '@/lib/tile-designer/photoScale'
import { PHOTO_COPY } from '@/lib/tile-designer/copyRound2'
import { PhotoLightTools, PhotoScale } from './stage/PhotoTools'
import type { SendReveal } from './moments/useSendReveal'
import PlateView, { type PlateViewHandle } from './plate/PlateView'
import { COPY } from '@/lib/tile-designer/copy'
import { KnownLengthField, KnownLengthMarks, startMark, type KnownMark } from './photo/KnownLength'
import { contactShadow } from './photo/contactShadow'
import { PaintMask } from './photo/PaintBack'
import ObjectLayer from './photo/ObjectLayer'
import { add, fillMask, overlaps, type Shape } from './photo/shapes'
import Loupe from './photo/Loupe'
import { blobReader, boundedResize, jpegComplete, readImageHeader } from '@/lib/tile-designer/imageHeader'

export type PhotoWallProps = {
  reveal?: SendReveal
  geometry: THREE.BufferGeometry | null
  layout: WallLayout | null
  finishes: Record<string, FinishId>
  seed: number
  onWallSizeChange?: (wallWidthMm: number, wallHeightMm: number) => void
  /** Where the visitor is: choosing a photo, placing the corners, or looking at the tiles on it. */
  onStepChange?: (step: PhotoStep) => void
  /** The hint and the controls render here (under the stage) when given; otherwise under the photo. */
  toolsEl?: HTMLElement | null
  /** The parent pins the current action under the panel and calls confirm(). */
  confirmOutside?: boolean
  active?: boolean
  onAction?: (label:string)=>void
  /** How far the resting view is zoomed in (PlateView detail). */
  detail?: number
  /** Accessible name of the composited view, including "Visualisation study". */
  imgLabel?: string
  /** Wall label for the snapshot (name, values, study code). */
  stamp?: { name: string; values: string; code: string }
  className?: string
}

export type PhotoStep = 'upload' | 'place' | 'objects' | 'view'

export type PhotoWallHandle = {
  /** Composited JPEG data URL, stamped bottom-left (delegates to PlateView). Null unless the visitor is on the composited view. */
  snapshot(): Promise<string | null>
  /** The composite without the wall label, for pictures saved on the device only (PlateView.still). Null unless on the composited view. */
  still(long: number): Promise<{ canvas: HTMLCanvasElement; focus: [number, number] } | null>
  /** The visitor's original photo, downscaled to max 1600 px (or to the long side given, for a thumbnail). */
  original(long?: number): Promise<string | null>
  /** Full-strength render, independent of the editing preview. */
  getPhoto(long?: number): Promise<string | null>
  /** Run the current step action. */
  confirm(): void
  hasPhoto(): boolean
  /** A new number each time a photo is loaded, null when there is none. Consent to attach is tied to it. */
  photoId(): number | null
  /** The wall point under a screen point, in mm from the wall's bottom-left corner. Null unless the composite is shown and no brush is out. */
  wallPointAt(clientX: number, clientY: number): [number, number] | null
}

/** All visitor-facing words, in one place so they are easy to move into a translation file. */
const T = COPY.photo

const WORK_MAX = 1600

type Step = PhotoStep
type LightSpec = WallPlate['light']
const DEFAULT_LIGHT: LightSpec = { ...OVERHEAD, colourK: 6500 }

/** How far past the photo's edge a corner may go, as a share of the photo's shorter side, the same on all four sides. */
const MARGIN = 0.12
const bandOf = (d: { w: number; h: number }) => MARGIN * Math.min(d.w, d.h)

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

/** Sun position in the photo from the light: direction = azimuth, distance from the wall centre = how grazing. */
const EL_MAX = 70
const EL_MIN = 8
function sunPoint(light: LightSpec, c: Pt, radius: number): Pt {
  const t = clamp((EL_MAX - light.elevationDeg) / (EL_MAX - EL_MIN), 0, 1)
  const a = (light.azimuthDeg * Math.PI) / 180
  return [c[0] + Math.cos(a) * t * radius, c[1] - Math.sin(a) * t * radius]
}
function lightFromSun(base: LightSpec, p: Pt, c: Pt, radius: number): LightSpec {
  const dx = p[0] - c[0]
  const dy = p[1] - c[1]
  let az = (Math.atan2(-dy, dx) * 180) / Math.PI
  if (az < 0) az += 360
  const t = clamp(Math.hypot(dx, dy) / radius, 0, 1)
  const el = EL_MAX - t * (EL_MAX - EL_MIN)
  return { ...base, azimuthDeg: Math.hypot(dx, dy) < 1 ? base.azimuthDeg : az, elevationDeg: el }
}

function toJpeg(canvas: HTMLCanvasElement, q: number): string {
  return canvas.toDataURL('image/jpeg', q)
}

/**
 * The photo, turned upright. A large photo is decoded straight to the working size (the long side WORK_MAX), read
 * from its header, so it is never held in memory at full size; the canvas resize in loadFile then has nothing left
 * to do. Unknown formats, small photos and browsers without decoder resizing decode at full size as before.
 */
async function decodeFile(file: File): Promise<CanvasImageSource & { width: number; height: number }> {
  const read = blobReader(file)
  if (!(await jpegComplete(read, file.size))) throw new Error('incomplete')
  try {
    const resize = boundedResize(await readImageHeader(read, file.size).catch(() => null), WORK_MAX)
    if (resize.resizeWidth && resize.resizeHeight) {
      try {
        const bmp = await createImageBitmap(file, { imageOrientation: 'from-image', ...resize })
        // A decoder that resized before turning the picture gives the two sides swapped: decode it whole instead.
        if (!(resize.resizeWidth !== resize.resizeHeight && bmp.width === resize.resizeHeight && bmp.height === resize.resizeWidth)) return bmp
        bmp.close()
      } catch { /* decoded whole below */ }
    }
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    // Older browsers: an <img> applies the EXIF turn by itself.
    const url = URL.createObjectURL(file)
    try {
      const img = new Image()
      img.decoding = 'async'
      img.src = url
      await img.decode()
      return img
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}

const PhotoWall = forwardRef<PhotoWallHandle, PhotoWallProps>(function PhotoWall(props, ref) {
  const trackTile = useTileTracker()
  const { className, onAction } = props

  const [step, setStep] = useState<Step>('upload')
  const [error, setError] = useState<string | null>(null)
  const [dim, setDim] = useState<{ w: number; h: number } | null>(null)
  const [quad, setQuad] = useState<Pt[]>([])
  /** The wall finder's ranked guesses for this photo; "Try another wall" steps through them. */
  const guessesRef = useRef<Pt[][]>([])
  const guessAt = useRef(0)
  const [sizeOpen, setSizeOpen] = useState(roomy)
  const [measurement, setMeasurement] = useState<Measurement>(initialMeasurement)
  /** One known length marked on the wall; while it is set it gives the wall's width instead of `measurement`. */
  const [mark, setMark] = useState<KnownMark | null>(null)
  const [samples, setSamples] = useState<Rectified | null>(null)
  const [sun, setSun] = useState<LightSpec | null>(null)
  const [warmth, setWarmth] = useState(0)
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const [maskVersion, setMaskVersion] = useState(0)
  const [loupeIdx, setLoupeIdx] = useState<number | null>(null)
  const [paintOn, setPaintOn] = useState(false)
  const [erase, setErase] = useState(false)
  const [brush, setBrush] = useState(0.35)
  const [hasPaint, setHasPaint] = useState(false)
  const [shapes,setShapes] = useState<Shape[]>([])
  const [selected, setSelected] = useState(-1)
  const [fade, setFade] = useState(55)
  const [preview, setPreview] = useState(false)
  const [picker, setPicker] = useState<'idle' | 'tap' | 'busy'>('idle')
  const finder = useRef<Worker | null>(null)
  const cancelPicker = useCallback(() => {
    finder.current?.terminate()
    finder.current = null
    setPicker('idle')
  }, [])
  useEffect(() => () => {
    finder.current?.terminate()
    finder.current = null
  }, [])
  const [message, announce] = useState('')
  const [undoCount, setUndoCount] = useState(0)
  const edits = useRef<{ shapes: Shape[]; selected: number; paint: boolean }[]>([])
  const eraser = useRef<PaintMask | null>(null)
  const combined = useRef<HTMLCanvasElement | null>(null)
  const objects = step === 'objects'
  const composite = objects || step === 'view'
  const populated = shapes.length > 0 || hasPaint
  const transparency = objects && (paintOn || selected >= 0 || preview) ? fade : 0
  const manualPick = picker !== 'idle'
  const mainLabel = manualPick ? 'Mark it by hand' : objects ? paintOn ? 'Done brushing' : populated ? 'Next: size and light' : 'Add object' : T.looksGood
  useEffect(() => { onAction?.(mainLabel) }, [mainLabel, onAction])
  useEffect(() => {
    if (props.active === false && objects) {
      cancelPicker()
      setSelected(-1)
      setPreview(false)
      setPaintOn(false)
    }
  }, [props.active, objects, cancelPicker])
  const [dropping, setDropping] = useState(false)
  const [cursor, setCursor] = useState<Pt | null>(null)

  const wrapRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<HTMLCanvasElement>(null)
  const photoRef = useRef<HTMLCanvasElement | null>(null)
  const pixelsRef = useRef<ImageData | null>(null)
  const maskRef = useRef<PaintMask | null>(null)
  const plateRef = useRef<PlateViewHandle>(null)
  const blobRef = useRef<string | null>(null)
  const dragRef = useRef<{ idx: number; dx: number; dy: number } | null>(null)
  const strokeRef = useRef<Pt | null>(null)
  const photoGen = useRef(0)
  const pickRef = useRef(0)
  const historyRef = useRef<Pt[][]>([])
  const [canUndo, setCanUndo] = useState(false)
  const keyRun = useRef<{ idx: number; t: number } | null>(null)

  /** The wall rectangle: the visitor's corners, with any edge that only marks the photo's border turned into a true wall line. */
  const wallQuad = useMemo<Pt[]>(() => (dim && quad.length === 4 ? repairOpenEdges(quad, dim.w, dim.h) : quad), [dim, quad])
  /** One focal length for the whole solve: read from the corners when they allow it, else a typical phone's. */
  const focalPx = useMemo(() => {
    if (!dim || quad.length !== 4) return 1000
    const phone = PHONE_FOCAL * Math.max(dim.w, dim.h)
    if (borderEdges(quad, dim.w, dim.h).some(Boolean)) return phone
    return focalFromQuad(quad, dim.w, dim.h) ?? phone
  }, [dim, quad])

  const ratio = useMemo(() => dim && wallQuad.length === 4
    ? rectifiedAspect(wallQuad, dim.w, dim.h, focalPx) : 1.25, [dim, wallQuad, focalPx])
  const markedMm = useMemo(() => {
    const H = mark && wallQuad.length === 4 ? unitToQuad(wallQuad) : null, toWall = H && invert3(H)
    return mark && toWall ? widthFromMark({ a: applyH(toWall, ...mark.a), b: applyH(toWall, ...mark.b), mm: mark.mm }, ratio) : null
  }, [mark, wallQuad, ratio])
  const { width: widthMm, height: hMm, limited } = photoSize(markedMm ? { axis: 'width', mm: Math.min(limits.width.max, Math.max(limits.width.min, markedMm)) } : measurement, ratio)
  // Reuse the rectified pixels when a measured height changes the wall aspect.
  const aspectForLight = widthMm / hMm
  const estimate = useMemo(() => {
    if (!samples) return { light: DEFAULT_LIGHT, confident: false }
    const { light, confident, colour } = photoLight(samples, aspectForLight)
    return { light: { ...light, colourK: estimateColourK(colour) }, confident }
  }, [samples, aspectForLight])
  const light = sun ?? estimate.light
  const softOverhead = !sun && !estimate.confident
  const matchPhoto = () => {
    setSun(null)
    setWarmth(0)
  }

  // Latest values for callbacks that outlive a render.
  const live = useRef({ step, quad, widthMm, hMm, dim, props, paintOn })
  live.current = { step, quad, widthMm, hMm, dim, props, paintOn }
  const confirmRef = useRef(() => {})

  useEffect(() => {
    props.onStepChange?.(step)
    if (props.active) {
      const section = props.toolsEl?.closest<HTMLElement>('[data-chapter]')
      section?.scrollIntoView({block:'start',behavior:'instant'})
      section?.focus({preventScroll:true})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  useEffect(() => {
    if (step !== 'upload') props.onWallSizeChange?.(widthMm, hMm)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widthMm, hMm, step])

  /** Plain photo, shown while the corners are placed. */
  const redraw = useCallback(() => {
    const cv = viewRef.current
    const photo = photoRef.current
    const d = live.current.dim
    if (!cv || !photo || !d) return
    cv.getContext('2d')?.drawImage(photo, 0, 0, d.w, d.h)
  }, [])

  useEffect(() => {
    if (step === 'place') redraw()
  }, [step, dim, redraw])

  // Blob URL of the working copy lives as long as the photo; revoked on change and unmount.
  const setBlob = useCallback((url: string | null) => {
    if (blobRef.current) URL.revokeObjectURL(blobRef.current)
    blobRef.current = url
    setBlobUrl(url)
  }, [])
  useEffect(
    () => () => {
      if (blobRef.current) URL.revokeObjectURL(blobRef.current)
      blobRef.current = null
    },
    [],
  )

  // ---- upload -------------------------------------------------------------------------------

  const loadFile = useCallback(async (file: File | undefined | null) => {
    if (!file) return
    // The last photo chosen wins: a large one still decoding must not replace a later, quicker one.
    const pick = ++pickRef.current
    setError(null)
    if (file.type && !file.type.startsWith('image/')) {
      setError(T.notPicture)
      return
    }
    try {
      const src = await decodeFile(file)
      if (pick !== pickRef.current) {
        if ('close' in src && typeof (src as ImageBitmap).close === 'function') (src as ImageBitmap).close()
        return
      }
      const sw = src.width
      const sh = src.height
      if (!sw || !sh) throw new Error('empty')
      const scale = Math.min(1, WORK_MAX / Math.max(sw, sh))
      const w = Math.max(2, Math.round(sw * scale))
      const h = Math.max(2, Math.round(sh * scale))
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const ctx = c.getContext('2d')!
      ctx.imageSmoothingQuality = 'high'
      // A transparent picture (a PNG cut-out) sits on white, the same in every view and in the brief.
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, w, h)
      ctx.drawImage(src, 0, 0, w, h)
      if ('close' in src && typeof (src as ImageBitmap).close === 'function') (src as ImageBitmap).close()
      photoGen.current++
      photoRef.current = c
      setMeasurement(initialMeasurement)
      setMark(null)
      maskRef.current = new PaintMask(w, h)
      eraser.current = new PaintMask(w,h)
      combined.current = document.createElement('canvas')
      combined.current.width=w
      combined.current.height=h
      edits.current=[]
      setUndoCount(0)
      setShapes([])
      cancelPicker()
      setSelected(-1)
      setPreview(false)
      setFade(55)
      setErase(false)
      setBrush(.35)
      announce('')
      setMaskVersion((v) => v + 1)
      setHasPaint(false)
      setPaintOn(false)
      const gen = photoGen.current
      setBlob(null)
      c.toBlob(
        (blob) => {
          if (blob && gen === photoGen.current) setBlob(URL.createObjectURL(blob))
        },
        'image/jpeg',
        0.9,
      )
      setDim({ w, h })
      pixelsRef.current = ctx.getImageData(0, 0, w, h)
      // Start on the largest plain area of the photo; if that guess is a sliver, start from a generous inset frame
      // instead, so the four handles never sit on top of each other. A small far wall (4% of the photo) still counts.
      const areaOf = (g: Pt[]) => Math.abs(g.reduce((acc, q, i) => { const n = g[(i + 1) % g.length]; return acc + q[0] * n[1] - n[0] * q[1] }, 0)) / 2
      const inset: Pt[] = [[0.18 * w, 0.16 * h], [0.82 * w, 0.16 * h], [0.82 * w, 0.84 * h], [0.18 * w, 0.84 * h]]
      const guesses = suggestWalls(pixelsRef.current).filter((g) => g.length === 4 && areaOf(g) >= 0.04 * w * h)
      const full: Pt[] = [[0,0],[w,0],[w,h],[0,h]]
      guessesRef.current = guesses.length > 1 ? guesses : guesses.length ? [guesses[0],inset] : [inset,full]
      guessAt.current = 0
      setQuad(guessesRef.current[0])
      historyRef.current = []
      setCanUndo(false)
      setStep('place')
      trackTile('tile_wall', 'photo_started')
    } catch {
      if (pick !== pickRef.current) return
      // iPhone photos (HEIC) open in Safari but not in most other browsers.
      const heic = /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name)
      setError(heic ? T.heicPhoto : T.badPhoto)
    }
  }, [setBlob, cancelPicker, trackTile])

  // ---- corners ------------------------------------------------------------------------------

  const toPhoto = useCallback((e: { clientX: number; clientY: number }): Pt => {
    const r = wrapRef.current!.getBoundingClientRect()
    const d = live.current.dim!
    return [((e.clientX - r.left) / r.width) * d.w, ((e.clientY - r.top) / r.height) * d.h]
  }, [])

  const moveCorner = useCallback((i: number, p: Pt) => {
    const d = live.current.dim
    if (!d) return
    setQuad((q) => {
      const next = q.map((v) => [...v] as Pt)
      const m = bandOf(d)
      const to: Pt = [clamp(p[0], -m, d.w + m), clamp(p[1], -m, d.h + m)]
      next[i] = to
      if (isValidQuad(next, d.w, d.h)) return next
      // Past the limit (the outline would fold over itself or close up), the corner goes as far towards the finger
      // as it can and waits there, instead of staying back where the limit was first met.
      const from = q[i]
      let lo = 0, hi = 1
      for (let k = 0; k < 12; k++) {
        const t = (lo + hi) / 2
        next[i] = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]
        if (isValidQuad(next, d.w, d.h)) lo = t
        else hi = t
      }
      if (lo === 0) return q
      next[i] = [from[0] + (to[0] - from[0]) * lo, from[1] + (to[1] - from[1]) * lo]
      return next
    })
  }, [])

  /** The finder's next guess for the wall (wrapping round), kept in the corner history so Undo comes back. */
  const nextGuess = () => {
    const g = guessesRef.current
    if (g.length < 2) return
    remember()
    guessAt.current = (guessAt.current + 1) % g.length
    setMeasurement(initialMeasurement)
    setMark(null)
    setQuad(g[guessAt.current].map((v) => [...v] as Pt))
  }

  const remember = () => {
    historyRef.current.push(live.current.quad.map((v) => [...v] as Pt))
    if (historyRef.current.length > 40) historyRef.current.shift()
    setCanUndo(true)
  }
  const undo = () => {
    const prev = historyRef.current.pop()
    if (prev) setQuad(prev)
    setCanUndo(historyRef.current.length > 0)
  }

  const onHandleDown = (i: number) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = toPhoto(e)
    const c = live.current.quad[i]
    remember()
    dragRef.current = { idx: i, dx: c[0] - p[0], dy: c[1] - p[1] }
    setLoupeIdx(i)
  }
  const onHandleMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current
    if (!d) return
    const p = toPhoto(e)
    moveCorner(d.idx, [p[0] + d.dx, p[1] + d.dy])
  }
  const onHandleUp = () => {
    dragRef.current = null
    setLoupeIdx(null)
  }
  const onHandleKey = (i: number) => (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      undo()
      return
    }
    const d = live.current.dim!
    const unit = Math.max(d.w, d.h) * (e.shiftKey ? 0.02 : 0.004)
    const dir: Record<string, Pt> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const v = dir[e.key]
    if (!v) return
    e.preventDefault()
    // One undo step per run of key presses on the same corner.
    const now = Date.now()
    if (!keyRun.current || keyRun.current.idx !== i || now - keyRun.current.t > 800) remember()
    keyRun.current = { idx: i, t: now }
    const c = live.current.quad[i]
    moveCorner(i, [c[0] + v[0] * unit, c[1] + v[1] * unit])
  }

  // ---- steps --------------------------------------------------------------------------------

  const confirmWall = () => {
    const photo = photoRef.current
    if (!photo) return
    if (!pixelsRef.current) pixelsRef.current = photo.getContext('2d')!.getImageData(0, 0, photo.width, photo.height)
    // Edge-aware paint-back: the brush compares the photo with the bare wall's own colour.
    const Hu = unitToQuad(wallQuad)
    if (!Hu) return
    const map = wallLightMap(pixelsRef.current, wallQuad, null, 40)
    setSamples(rectify(pixelsRef.current, Hu))
    matchPhoto()
    maskRef.current?.setGuide(null, null)
    const Hinv = invert3(Hu)
    if (map && Hinv) {
      const n = 40
      maskRef.current?.setGuide(pixelsRef.current, (x, y) => {
        const [u, v] = applyH(Hinv, x, y)
        if (!(u > -0.01 && u < 1.01 && v > -0.01 && v < 1.01)) return null
        const fx = clamp(u * n - 0.5, 0, n - 1), fy = clamp(v * n - 0.5, 0, n - 1)
        const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(n - 1, x0 + 1), y1 = Math.min(n - 1, y0 + 1)
        const tx = fx - x0, ty = fy - y0
        const at = (i: number, j: number, c: number) => map.map[4 * (j * n + i) + c]
        const out: [number, number, number] = [0, 0, 0]
        for (let c = 0; c < 3; c++) out[c] = (at(x0, y0, c) * (1 - tx) + at(x1, y0, c) * tx) * (1 - ty) + (at(x0, y1, c) * (1 - tx) + at(x1, y1, c) * tx) * ty
        return out
      })
    }
    setPaintOn(false)
    setStep('objects')
    trackTile('tile_wall', 'wall_marked')
  }

  const backToCorners = () => {
    setSamples(null)
    setPaintOn(false)
    setStep('place')
  }

  const reset = () => {
    photoGen.current++
    photoRef.current = null
    pixelsRef.current = null
    maskRef.current = null
    setBlob(null)
    setDim(null)
    setSamples(null)
    setPaintOn(false)
    setHasPaint(false)
    eraser.current=null
    combined.current=null
    edits.current=[]
    setShapes([])
    setError(null)
    setStep('upload')
  }

  // ---- sun ----------------------------------------------------------------------------------

  const sunGeom = useMemo(() => {
    if (!dim || quad.length !== 4) return null
    const H = unitToQuad(quad)
    if (!H) return null
    const c = applyH(H, 0.5, 0.5)
    const xs = quad.map((q) => q[0])
    const ys = quad.map((q) => q[1])
    const bw = Math.max(...xs) - Math.min(...xs)
    const bh = Math.max(...ys) - Math.min(...ys)
    return { c, radius: Math.max(40, 0.6 * ((bw + bh) / 2)) }
  }, [dim, quad])

  const applySun = (p: Pt) => {
    if (sunGeom) setSun(lightFromSun(light, p, sunGeom.c, sunGeom.radius))
  }

  const sunPos = sunGeom && dim ? sunPoint(light, sunGeom.c, sunGeom.radius) : null
  const sunClamped: Pt | null =
    sunPos && dim ? [clamp(sunPos[0], 24, dim.w - 24), clamp(sunPos[1], 24, dim.h - 24)] : null

  const onSunDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { idx: -1, dx: 0, dy: 0 }
  }
  const onSunMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current) return
    applySun(toPhoto(e))
  }
  const onSunKey = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const d = live.current.dim
    if (!d || !sunClamped) return
    const unit = Math.max(d.w, d.h) * (e.shiftKey ? 0.05 : 0.015)
    const dir: Record<string, Pt> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const v = dir[e.key]
    if (!v) return
    e.preventDefault()
    applySun([sunClamped[0] + v[0] * unit, sunClamped[1] + v[1] * unit])
  }

  // ---- paint back ---------------------------------------------------------------------------

  // One redraw per frame however fast the pointer moves.
  const redrawPending = useRef(false)
  const requestRedraw = () => {
    if (redrawPending.current) return
    redrawPending.current = true
    requestAnimationFrame(() => {
      redrawPending.current = false
      setMaskVersion((v) => v + 1)
    })
  }
  const brushRadius = () => 12 + brush * 70
  // A toggle that swaps one button for another hands focus to the new one, so keyboard users stay in place.
  const refocus = (sel: string) => requestAnimationFrame(() => document.querySelector<HTMLElement>(sel)?.focus({preventScroll:true}))
  const onPaintDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = toPhoto(e)
    strokeRef.current = p
    eraser.current?.beginStroke(brushRadius(), !erase)
    eraser.current?.stroke(...p, ...p, brushRadius(), !erase)
    maskRef.current?.beginStroke(brushRadius(), erase)
    maskRef.current?.stroke(p[0], p[1], p[0], p[1], brushRadius(), erase)
    setHasPaint(!!maskRef.current?.hasPaint)
    setCursor(p)
    requestRedraw()
  }
  const onPaintMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) return
    const p = toPhoto(e)
    setCursor(p)
    const s = strokeRef.current
    if (!s) return
    eraser.current?.stroke(...s, ...p, brushRadius(), !erase)
    maskRef.current?.stroke(s[0], s[1], p[0], p[1], brushRadius(), erase)
    strokeRef.current = p
    requestRedraw()
  }
  const record = (paint = false) => {
    const stack = edits.current
    stack.push({ shapes, selected, paint })
    // PaintMask evicts old strokes by byte size. Never undo beyond either mask.
    let depth = Math.min(maskRef.current?.depth ?? 0, eraser.current?.depth ?? 0)
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].paint && --depth < 0) { stack.splice(0, i + 1); break }
    }
    setUndoCount(stack.length)
  }
  const refreshPaint = () => {
    setHasPaint(!!(maskRef.current?.hasPaint || eraser.current?.hasPaint))
    requestRedraw()
  }
  const onPaintUp = (e: ReactPointerEvent) => {
    if (!e.isPrimary || !strokeRef.current) return
    strokeRef.current = null
    if (e.type === 'pointercancel') {
      maskRef.current?.cancelStroke()
      eraser.current?.cancelStroke()
    } else {
      maskRef.current?.endStroke()
      eraser.current?.endStroke(false)
      if (!erase && maskRef.current?.hasPaint) trackTile('tile_wall', 'object_added')
      record(true)
    }
    refreshPaint()
    setCursor(null)
  }
  const clearPaint = () => {
    maskRef.current?.clear(true)
    eraser.current?.clear(true)
    record(true)
    refreshPaint()
    announce('Brush cleared.')
  }
  const select = (index: number) => {
    cancelPicker()
    setSelected(index)
    setPreview(false)
    announce(index < 0 ? 'Selection cleared.' : `Object ${index + 1} selected.`)
  }
  const change = (index: number, shape: Shape | null, note: string) => {
    record()
    const next = shapes.slice()
    if (shape) next[index] = shape
    else next.splice(index, 1)
    setShapes(next)
    if (next.length > shapes.length) trackTile('tile_wall', 'object_added')
    select(shape ? index : -1)
    announce(note)
    requestRedraw()
  }
  const pickObject = (event: React.MouseEvent) => {
    const photo = photoRef.current
    if (!photo || !dim || picker !== 'tap' || finder.current || shapes.length >= 8) return
    const [x, y] = toPhoto(event)
    const finish = (points: Pt[] | null) => {
      cancelPicker()
      if (!points) {
        announce('Mark it by hand')
        return
      }
      change(shapes.length, { soft: false, points: points.map(([u, v]) => [u * dim.w, v * dim.h]) }, 'Object added.')
      refocus('.td-object-layer .td-point')
    }
    try {
      const canvas = document.createElement('canvas')
      const scale = Math.min(1, 480 / dim.w, 400 / dim.h)
      const width = canvas.width = Math.round(dim.w * scale)
      const height = canvas.height = Math.round(dim.h * scale)
      const ctx = canvas.getContext('2d')
      if (!ctx) return finish(null)
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(photo, 0, 0, width, height)
      const pixels = ctx.getImageData(0, 0, width, height).data
      const worker = new Worker(new URL('./photo/select.worker.mjs', import.meta.url), { type: 'module' })
      finder.current = worker
      setPicker('busy')
      worker.onmessage = e => { if (finder.current === worker) finish(e.data) }
      worker.onerror = () => { if (finder.current === worker) finish(null) }
      worker.postMessage({
        pixels, width, height, tap: [x / dim.w, y / dim.h],
        wall: quad.map(([u, v]) => [u / dim.w, v / dim.h]),
      }, [pixels.buffer])
    } catch {
      finish(null)
    }
  }
  const addObject = () => {
    if (!dim || !wrapRef.current) return
    if (shapes.length >= 8) return announce('8 objects is the most. Use the brush for the rest.')
    const offset = shapes.length * 24 * dim.w / wrapRef.current.getBoundingClientRect().width
    change(shapes.length, add(quad, dim, offset), 'Object added.')
    refocus('.td-object-layer .td-point')
  }
  const undoEdit = () => {
    const last = edits.current.pop()
    if (!last) return
    if (last.paint) {
      maskRef.current?.undo()
      eraser.current?.undo()
    }
    setShapes(last.shapes)
    select(last.selected)
    setUndoCount(edits.current.length)
    refreshPaint()
    announce('Edit undone.')
  }
  const leaveObjects = (back = false) => {
    select(-1)
    setPaintOn(false)
    if (back) backToCorners()
    else setStep('view')
  }
  confirmRef.current = manualPick ? addObject : objects ? paintOn ? () => {
    setPaintOn(false)
    setPreview(false)
    refocus('.td-pt-paint')
  } : populated ? () => leaveObjects() : addObject : confirmWall

  useEffect(() => {
    if (!props.active) return
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return
      if (objects && e.key === 'Escape') select(-1)
      if ((objects || step === 'place') && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (objects) undoEdit()
        else undo()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const foreground = useMemo(() => {
    const canvas = combined.current
    if (!canvas || !maskRef.current || !eraser.current || !populated) return null
    fillMask(canvas, shapes, maskRef.current.canvas, eraser.current.canvas)
    return canvas
    // PaintMask mutates its canvas in place, maskVersion marks each new frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapes, populated, maskVersion])

  // ---- contact shadow -------------------------------------------------------------------------

  // Drawn on entry, on leaving the brush and once the sun rests, never while something is being dragged.
  const [shadowRun, setShadowRun] = useState(0)
  const shadowFrom = `${widthMm}|${hMm}|${Math.round(light.azimuthDeg / 10)}|${softOverhead}|${maskVersion}`
  const shadowMade = useRef('')
  useEffect(() => {
    if (!composite || paintOn || shadowMade.current === shadowFrom) return
    const t = window.setTimeout(() => setShadowRun((v) => v + 1), 300)
    return () => window.clearTimeout(t)
  }, [composite, paintOn, shadowFrom])
  const shadow = useMemo(() => {
    if (!composite || !dim || wallQuad.length !== 4) return null
    shadowMade.current = shadowFrom
    return contactShadow({ mask: foreground, w: dim.w, h: dim.h, quad: wallQuad, widthM: widthMm / 1000, heightM: hMm / 1000, azimuthDeg: light.azimuthDeg, directed: !softOverhead })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, dim, wallQuad, shadowRun])

  // ---- the visitor plate ---------------------------------------------------------------------

  const plate = useMemo<WallPlate | null>(() => {
    if (!composite || !blobUrl || !dim || wallQuad.length !== 4) return null
    return {
      format: 'numu-wall-plate',
      version: 1,
      id: 'visitor',
      name: 'Your wall',
      kind: 'visitor',
      image: { width: dim.w, height: dim.h },
      background: { src: blobUrl },
      wall: {
        corners: [wallQuad[0], wallQuad[1], wallQuad[2], wallQuad[3]],
        widthM: widthMm / 1000,
        heightM: hMm / 1000,
      },
      camera: { verticalFovDeg: (2 * Math.atan(dim.h / 2 / focalPx) * 180) / Math.PI },
      light: shadow ? { ...estimate.light, occlusion: { src: shadow } } : estimate.light,
    } as WallPlate
  }, [composite, blobUrl, dim, wallQuad, widthMm, hMm, focalPx, estimate, shadow])

  // ---- handle for the parent ----------------------------------------------------------------

  useImperativeHandle(
    ref,
    () => ({
      hasPhoto: () => !!photoRef.current,
      photoId: () => (photoRef.current ? photoGen.current : null),
      wallPointAt: (x: number, y: number) => (live.current.step === 'view' && !live.current.paintOn ? plateRef.current?.wallPointAt(x, y) ?? null : null),
      confirm: () => { confirmRef.current() },
      async getPhoto(long = 1600) {
        const frame = await plateRef.current?.still(long)
        return frame ? toJpeg(frame.canvas, 0.8) : null
      },
      async original(long = 1600) {
        const photo = photoRef.current
        if (!photo) return null
        const s = Math.min(1, long / Math.max(photo.width, photo.height))
        if (s === 1) return toJpeg(photo, 0.8)
        const c = document.createElement('canvas')
        c.width = Math.round(photo.width * s)
        c.height = Math.round(photo.height * s)
        c.getContext('2d')!.drawImage(photo, 0, 0, c.width, c.height)
        return toJpeg(c, 0.8)
      },
      async snapshot() {
        if (!plateRef.current) return null
        return (await plateRef.current?.snapshot()) ?? null
      },
      async still(long: number) {
        if (!plateRef.current) return null
        return (await plateRef.current?.still(long)) ?? null
      },
    }),
    [],
  )

  // ---- view ---------------------------------------------------------------------------------

  const pct = (v: number, total: number) => `${(v / total) * 100}%`

  if (step === 'upload' || !dim) {
    return (
      <div className={`td-pw td-pw-upload ${className ?? ''}`}>
        <label
          onDragOver={(e) => {
            e.preventDefault()
            setDropping(true)
          }}
          onDragLeave={() => setDropping(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDropping(false)
            loadFile(e.dataTransfer.files?.[0])
          }}
          className={`td-drop${dropping ? ' is-dropping' : ''}`}
        >
          <span className="td-example">
            <svg viewBox="0 0 2560 1707" aria-hidden="true">
              <image href="/tile-designer/rooms/lobby/day-thumb.webp" width="2560" height="1707"/>
              <polygon points="342,283 2127,338 2127,1289 342,1332" stroke="white" strokeWidth="22" strokeDasharray="64 36" fill="#ffffff15"/>
            </svg>
            Example
          </span>
          <span className="td-drop-title">{T.addPhoto}</span>
          <span className="td-drop-sub">{COPY.room.photoNote}</span>
          <input
            type="file"
            accept="image/*"
            className="td-sr"
            onChange={(e) => {
              loadFile(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </label>
        {props.toolsEl && createPortal(<div className="td-drop-foot">
          <label className="td-primary td-file-btn">
            {T.takePhoto}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="td-sr"
              onChange={(e) => {
                loadFile(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </label>
          <button type="button" className="td-ghost td-library" onClick={()=>document.querySelector<HTMLInputElement>('.td-drop input')?.click()}>Choose from library</button>
          {error && (
            <p role="alert" className="td-note">
              {error}
            </p>
          )}
        </div>,props.toolsEl)}
      </div>
    )
  }

  const aspect = dim.w / dim.h
  const placing = step === 'place'
  const viewing = step === 'view'
  /** While placing, the photo shrinks a little so corners can be taken past its edge. The band is one width all
   *  round, so a tall phone photo gives up less of its height than a share of its own height would take. */
  const band = bandOf(dim)
  const fitW = placing ? dim.w / (dim.w + 2 * band) : 1
  const fitH = placing ? dim.h / (dim.h + 2 * band) : 1

  const chosen = shapes[selected]
  const cycle = (direction: number) => select(selected < 0 ? direction > 0 ? 0 : shapes.length - 1 : (selected + direction + shapes.length) % shapes.length)
  const tools = (
    <div className="td-pt">
      <div className="td-step-line" aria-live="polite">
        {!placing && <button type="button" onClick={() => objects ? leaveObjects(true) : setStep('objects')}>Back</button>}
        <span className="td-sub">Step {placing ? 1 : objects ? 2 : 3} of 3</span>
        {objects && <button type="button" disabled={!undoCount} onClick={undoEdit}>Undo</button>}
        {viewing && <Reset apply={() => {
          setMeasurement(initialMeasurement)
          setMark(null)
          matchPhoto()
          return () => {
            setMeasurement(measurement)
            setMark(mark)
            setSun(sun)
            setWarmth(warmth)
          }
        }} />}
      </div>
      <h2>{placing ? 'Mark the wall' : objects ? 'Bring objects to the front' : 'Size and light'}</h2>
      {placing && <>
        <p className="td-pt-hint">{T.placeHint}<span className="td-pt-hint2">{T.placeHint2}</span></p>
        <div className="td-pt-actions">
          <button type="button" disabled={!canUndo} onClick={undo} className="td-ghost">Undo</button>
          <button type="button" onClick={nextGuess} className="td-ghost">{T.anotherWall}</button>
          <button type="button" onClick={reset} className="td-ghost">{T.changePhoto}</button>
        </div>
      </>}
      {objects && <>
        <label className="td-fade-control">Tiles
          <input type="range" min="0" max="100" value={transparency} aria-label="Tiles / Photo" aria-valuetext={`Tiles ${100 - transparency}%`}
            style={{ ['--td-fill' as string]: transparency + '%' }} onChange={e => { setFade(+e.target.value); setPreview(true) }} />
          Photo
        </label>
        <p className="td-pt-hint" aria-live="polite">
          {picker === 'busy' ? 'Finding the outline…' : picker === 'tap' ? 'Tap the centre of one object.' :
            paintOn ? T.paintHint : message === 'Mark it by hand' ? message :
            chosen && !overlaps(chosen, quad) ? 'This object is off the wall. Drag it onto the wall to see its effect.' : shapes.length ? 'Drag points. Tap an edge to add one. Tap a point to remove it.' : 'Outline furniture or plants to keep them in front of the tiles.'}
          <span className={message.includes('most') || message.includes('needs') ? 'td-pt-hint2' : 'td-sr'}>{message}</span>
        </p>
        <div className="td-pt-actions">
          {paintOn ? <>
            <div role="radiogroup" aria-label={T.paintBack} className="td-seg">
              {[
                { label: T.brush, v: false },
                { label: T.eraser, v: true },
              ].map((o) => (
                <button key={o.label} type="button" role="radio" aria-checked={erase === o.v} onClick={() => setErase(o.v)} className={`td-seg-btn${erase === o.v ? ' is-on' : ''}`}>
                  {o.label}
                </button>
              ))}
            </div>
            <label className="td-pt-brush">
              <span aria-hidden="true">{T.fine}</span>
              <input type="range" min={0} max={1} step={0.01} value={brush} aria-label={T.size} onChange={(e) => setBrush(Number(e.target.value))}
                style={{ ['--td-fill' as string]: `${Math.round(brush * 100)}%` }} />
              <span aria-hidden="true">{T.broad}</span>
            </label>
          </> : <>
            <button type="button" className="td-ghost" disabled={shapes.length >= 8} aria-pressed={picker !== 'idle'}
              onClick={() => {
                if (picker !== 'idle') return cancelPicker()
                announce('')
                setPicker('tap')
              }}>{picker === 'idle' ? 'Select object' : 'Cancel'}</button>
            {populated && !manualPick && <button type="button" className="td-ghost" onClick={addObject}>Add object</button>}
            <button type="button" className="td-ghost td-pt-paint" onClick={() => { cancelPicker(); setPaintOn(true); refocus('.td-pt [role=radio]') }}>Brush edges</button>
          </>}
          {paintOn && <button type="button" disabled={!hasPaint} className="td-ghost" onClick={clearPaint}>Clear brush</button>}
        </div>
        {!paintOn && !populated && <button type="button" className="td-skip" onClick={() => leaveObjects()}>Nothing stands in front</button>}
        {!paintOn && picker === 'idle' && shapes.length > 0 && <div className="td-object-row">
          <button type="button" aria-label="Previous object" onClick={() => cycle(-1)}>‹</button>
          <span>{chosen ? `Object ${selected + 1} of ${shapes.length}` : 'Select object'}</span>
          <button type="button" aria-label="Next object" onClick={() => cycle(1)}>›</button>
          {chosen && <button type="button" className="td-remove" onClick={() => change(selected, null, 'Object removed.')}>Remove object</button>}
        </div>}
        {!paintOn && picker === 'idle' && chosen && <div className="td-object-row">Edges
          {['Straight', 'Soft'].map((label, i) => <button type="button" key={label} aria-pressed={chosen.soft === !!i} className="td-ghost"
            onClick={() => { if (chosen.soft !== !!i) change(selected, { ...chosen, soft: !!i }, label + ' edges.') }}>{label}</button>)}
        </div>}
      </>}
      {viewing && <>
        <p className="td-pt-hint">
          <span className="td-direction-touch">Drag the sun to move the light.</span>
          <span className="td-direction-keys">{PHOTO_COPY.direction}</span>
        </p>
        <PhotoLightTools warmth={warmth} setWarmth={setWarmth} reset={matchPhoto} overhead={softOverhead} />
        <PhotoScale width={widthMm} height={hMm} limited={limited} axis={markedMm ? 'width' : measurement.axis} apply={(m) => { setMark(null); setMeasurement(m) }} open={sizeOpen} onOpen={setSizeOpen}>
          <KnownLengthField mark={mark} usable={!!markedMm} start={() => { setMark(startMark(wallQuad, widthMm, dim)); refocus('#photo-known') }}
            stop={() => { setMark(null); setMeasurement({ axis: 'width', mm: widthMm }); refocus('.td-known-on') }} setMm={(mm) => setMark((v) => v && { ...v, mm })} />
        </PhotoScale>
      </>}
      {!props.confirmOutside && !viewing && <button type="button" className="td-primary" onClick={() => confirmRef.current()}>{mainLabel}</button>}
    </div>
  )

  return (
    <div className={`td-pw${placing ? ' is-placing' : ''} ${className ?? ''}`}>
      {/* The photo takes the whole stage; while placing it leaves room for the tabs above and the label below. */}
      <div className="td-pw-fit" style={{ containerType: 'size' }}>
      <div
        ref={wrapRef}
        className="relative select-none bg-[var(--td-well)]"
        style={{ width: `min(${100 * fitW}cqw, calc(${100 * fitH}cqh * ${aspect}))`, aspectRatio: `${dim.w} / ${dim.h}` }}
      >
        {placing && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute border border-dashed border-[rgba(255,255,255,.35)] bg-[rgba(255,255,255,.06)]"
            style={{ inset: `-${(band / dim.h) * 100}% -${(band / dim.w) * 100}%` }}
          />
        )}
        {placing && (
          <canvas ref={viewRef} width={dim.w} height={dim.h} className="absolute inset-0 block h-full w-full" aria-hidden="true" />
        )}
        {composite && (
          <div className={`absolute inset-0${shadowRun ? ' td-pw-keep' : ''}`} role="img" aria-label={props.imgLabel}>
            <PlateView
              ref={plateRef}
              reveal={props.reveal}
              plate={plate}
              light={light}
              warmth={warmth}
              softOverhead={softOverhead}
              foregroundCanvas={foreground}
              maskVersion={maskVersion}
              geometry={props.geometry}
              layout={props.layout}
              finishes={props.finishes}
              seed={props.seed}
              detail={props.detail}
              stamp={props.stamp}
            />
          </div>
        )}

        {placing && (
          <>
            <svg
              className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
              viewBox={`0 0 ${dim.w} ${dim.h}`}
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <polygon
                points={quad.map((p) => p.join(',')).join(' ')}
                fill="rgba(245,241,232,0.10)"
                stroke="#1a1714"
                strokeWidth="4"
                vectorEffect="non-scaling-stroke"
              />
              <polygon
                points={quad.map((p) => p.join(',')).join(' ')}
                fill="none"
                stroke="#f5f1e8"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            {quad.map((p, i) => (
              <button
                key={i}
                type="button"
                aria-label={`${T.cornerNames[i]}. ${T.cornerHelp}`}
                onPointerDown={onHandleDown(i)}
                onPointerMove={onHandleMove}
                onPointerUp={onHandleUp}
                onPointerCancel={onHandleUp}
                onKeyDown={onHandleKey(i)}
                onBlur={() => setLoupeIdx((v) => (v === i ? null : v))}
                className="td-handle"
                style={{ left: pct(p[0], dim.w), top: pct(p[1], dim.h), touchAction: 'none' }}
              >
                <span aria-hidden="true" />
              </button>
            ))}
            {loupeIdx !== null && quad[loupeIdx] && (
              <Loupe
                source={photoRef.current}
                x={quad[loupeIdx][0]}
                y={quad[loupeIdx][1]}
                photoW={dim.w}
                photoH={dim.h}
              />
            )}
          </>
        )}

        {objects && blobUrl && <div className="td-photo-fade absolute inset-0 pointer-events-none"
          style={{backgroundImage:`url("${blobUrl}")`,backgroundSize:'100% 100%',opacity:picker !== 'idle' ? 1 : transparency/100}}/>}
        {objects && picker !== 'idle' && <button type="button" aria-label="Tap the centre of one object"
          className="absolute inset-0 z-20 w-full cursor-crosshair" onClick={pickObject} />}
        {objects && picker === 'idle' && !paintOn && <ObjectLayer dim={dim} quad={quad} photo={photoRef.current}
          shapes={shapes} selected={selected} select={select} change={change} announce={announce} toPhoto={toPhoto}/>}
        {viewing && props.active && mark && <KnownLengthMarks mark={mark} dim={dim} photo={photoRef.current} toPhoto={toPhoto} onChange={setMark} />}

        {viewing && !paintOn && sunClamped && (
          <button
            type="button"
            aria-label={T.sunLabel}
            onPointerDown={onSunDown}
            onPointerMove={onSunMove}
            onPointerUp={() => (dragRef.current = null)}
            onPointerCancel={() => (dragRef.current = null)}
            onKeyDown={onSunKey}
            className="td-sun"
            style={{ left: `clamp(24px, ${pct(sunClamped[0], dim.w)}, 100% - 24px)`, top: `clamp(24px, ${pct(sunClamped[1], dim.h)}, 100% - 24px)`, touchAction: 'none' }}
          >
            <svg width="24" height="24" viewBox="0 0 26 26" fill="none" aria-hidden="true">
              <circle cx="13" cy="13" r="4.5" fill="currentColor" />
              {Array.from({ length: 8 }).map((_, k) => {
                const a = (k * Math.PI) / 4
                return (
                  <line
                    key={k}
                    x1={13 + Math.cos(a) * 7.5}
                    y1={13 + Math.sin(a) * 7.5}
                    x2={13 + Math.cos(a) * 10.5}
                    y2={13 + Math.sin(a) * 10.5}
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                )
              })}
            </svg>
          </button>
        )}

        {objects && paintOn && (
          <div
            className="absolute inset-0 z-20 cursor-none"
            style={{ touchAction: 'none' }}
            onPointerDown={onPaintDown}
            onPointerMove={onPaintMove}
            onPointerUp={onPaintUp}
            onPointerCancel={onPaintUp}
            onPointerLeave={() => {
              setCursor(null)
            }}
          >
            {cursor && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute rounded-full border border-[#f5f1e8] shadow-[0_0_0_1px_#1a1714]"
                style={{
                  left: pct(cursor[0], dim.w),
                  top: pct(cursor[1], dim.h),
                  width: pct(brushRadius() * 2, dim.w),
                  aspectRatio: '1 / 1',
                  transform: 'translate(-50%, -50%)',
                }}
              />
            )}
          </div>
        )}
      </div>
      </div>

      {props.toolsEl ? createPortal(tools, props.toolsEl) : tools}
    </div>
  )
})

export default PhotoWall
