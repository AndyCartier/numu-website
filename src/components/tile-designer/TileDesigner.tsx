'use client'

import { BuildEntry } from './stage/BuildEntry'
import { DrawEntry } from './stage/DrawEntry'
import { drawingAtSize, fitDrawing } from '@/lib/tile-designer/drawing/fit'
import { DRAW_COPY } from '@/lib/tile-designer/copyRound2'
import { TileAnalytics } from './TileAnalytics'
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { Drawing, FamilyId, FinishId, ShapeSpec, SizeSpec, TileDesign, WallCell, WallSpec } from '@/lib/tile-designer/types'
import { checkPlate, type PlateIndex, type WallPlate } from '@/lib/tile-designer/plate'
import { COPY, fill, specimenWords } from '@/lib/tile-designer/copy'
import { defaultControls, defaultDesignShape, defaultFrame, selectFamily } from '@/lib/tile-designer/families'
import { buildHeightfield } from '@/lib/tile-designer/heightfield'
import { tileOutline } from '@/lib/tile-designer/outline'
import { cellAtPoint, fitWall, handMap, layoutOne, layoutWall, PLAIN_WALL_MM } from '@/lib/tile-designer/layout'
import { checkMould } from '@/lib/tile-designer/mouldCheck'
import { assignFinishes, cellKey, countFinishes, defaultWall, finishStages, FINISH_ORDER, nextFinish, representativeFinish } from '@/lib/tile-designer/arrangement'
import { cleanView, DEFAULT_LIGHT, readView, setViewParams, viewQuery, type LinkView } from '@/lib/tile-designer/linkView'
import { decodeDesign, designLink, encodeDesign, MAX_OVERRIDES, studyCode } from '@/lib/tile-designer/share'
import { clearSaved, readSaved, serializeSaved, writeSaved, type SavedStep as Step } from '@/lib/tile-designer/saved'
import ShareLink from './ShareLink'
import PackLink from './sheet/PackLink'
import { finishSample } from './finishSample'
import LateCloseUp, { renderWallFlat } from './load/LateCloseUp'
import type { SnapshotHandle } from './TileCloseUp'
import type { PlateViewHandle } from './plate/PlateView'
import type { PhotoStep, PhotoWallHandle } from './PhotoWall'
import type { FlatWallHandle } from './FlatWall'
import { Chips } from './controls'
import { loadTileSolid, useTileSolid } from './load/useTileSolid'
import { useLateFinishCrops } from './load/useLateFinishCrops'
import { markFonts, stampCanvas } from './stamp'
import { Options, Reset, roomy } from './Options'
import ChapterCue from './stage/ChapterCue'
import StageZoom from './stage/StageZoom'
import StageMark from './stage/StageMark'
import WallLabel from './WallLabel'
import { useSendReveal } from './moments/useSendReveal'
import { useSettle } from './useSettle'
import { useFirstLight } from './intro/useFirstLight'
import { RESTING_LIGHT } from './intro/curves'
import SizeControls from './stage/SizeControls'
import FinishControls from './stage/FinishControls'
import RoomStage from './stage/RoomStage'
import { LEAD_FLAGS } from '@/lib/tile-designer/leadFlags'
import LeadCapture, { useLeadOffer } from './LeadCapture'
import FirstFinish from './FirstFinish'
import GrownLoop from './GrownLoop'
import { STAGE_COPY } from '@/lib/tile-designer/copyRound2'
import { chapterFor, CHAPTERS, steps as STEPS, type ChapterId } from './stage/chapters'
import { useChapterScroll } from './stage/useChapterScroll'
import ChapterIndex from './stage/ChapterIndex'
import { usePatternDrag } from './stage/usePatternDrag'
import { BorderControls, ReliefControls, ShapeControls } from './stage/ShapeControls'

type RoomEntry = PlateIndex['rooms'][number]
function defaultDesign(): TileDesign {
  return { v: 3, shape: defaultDesignShape(), size: { outline: 'square', widthMm: 300, heightMm: 300 }, wall: defaultWall() }
}

/** A shared design from ?d=, read before the first render so the first frame is already the visitor's tile. */
function sharedDesign(): TileDesign | null {
  if (typeof window === 'undefined') return null
  const d = new URLSearchParams(window.location.search).get('d')
  const decoded = d ? decodeDesign(d) : null
  return decoded
}
const DEFAULT_CODE = encodeDesign(defaultDesign())
/**
 * Where the visitor starts. A share link opens on its design, on the Room step (the tile is ready, so seeing it at
 * scale and sending are next). A design kept in this browser (saved.ts) comes back with its step and room, also
 * when the link opened is the one for that same design (a reload, or the link from the visitor's own email).
 */
type Start = { frameTouched?: boolean; kind: 'fresh' | 'shared' | 'restored'; design: TileDesign; step: Step; visited: Step[]; room: string | null; light: string; photo: boolean; wallMm?: readonly [number, number]; fit?: boolean }
function startState(): Start {
  const shared = sharedDesign()
  const saved = typeof window === 'undefined' ? null : readSaved()
  // The wall, fit, room and light a newer link carries (linkView.ts). They win over what this browser kept.
  const view: LinkView = shared ? readView(new URLSearchParams(window.location.search)) : {}
  const sees = viewQuery(view) !== '' && { wallMm: view.wallMm, fit: view.fit, light: view.light ?? DEFAULT_LIGHT, ...(view.room && { room: view.room }) }
  const pristine = saved && saved.d === DEFAULT_CODE && saved.step === 'shape' && !saved.wallMm && !saved.fit
  if (saved && !pristine && (!shared || saved.d === encodeDesign(shared))) {
    // A sent brief is not offered for sending again on its own: the visitor comes back to the rooms.
    const step: Step = saved.sent && saved.step === 'send' ? 'room' : saved.step
    return { kind: 'restored', frameTouched: saved.frameTouched, design: saved.design, step, visited: saved.visited, room: saved.room, light: saved.light, photo: saved.photo, wallMm: saved.wallMm, fit: saved.fit, ...sees }
  }
  if (shared) return { kind: 'shared', design: shared, step: 'room', visited: ['shape', 'size', 'finish', 'room'], photo: false, wallMm: view.wallMm, fit: view.fit, room: view.room ?? null, light: view.light ?? DEFAULT_LIGHT }
  return { kind: 'fresh', design: defaultDesign(), step: 'shape', visited: ['shape'], room: null, light: 'day', photo: false }
}
/** Takes ?d= out of the address bar once the design on screen is no longer the one it names, so a reload keeps the
 *  visitor's changes (they come back from saved.ts) instead of reopening the link. */
function dropShareParam() {
  const url = new URL(window.location.href)
  if (!url.searchParams.has('d')) return
  url.searchParams.delete('d')
  setViewParams(url.searchParams, null)
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
}
/** The link's design is unchanged but the visitor moved on to another wall, room or light: a reload keeps that too. */
function syncViewParams(view: LinkView) {
  const url = new URL(window.location.href)
  if (viewQuery(readView(url.searchParams)) === viewQuery(view)) return
  setViewParams(url.searchParams, view)
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
}

const plateCache = new Map<string, Promise<WallPlate | null>>()
function loadPlate(url: string) {
  let p = plateCache.get(url)
  if (!p) {
    p = fetch(url).then(r => (r.ok ? r.json() : null)).then(json => (json && checkPlate(json).length === 0 ? (json as WallPlate) : null)).catch(() => null)
    p.then(v => { if (!v) plateCache.delete(url) })
    plateCache.set(url, p)
  }
  return p
}
const warmedImages = new Set<string>()
function warmPlate(url: string | undefined) {
  if (!url) return
  loadPlate(url).then(plate => {
    if (!plate) return
    // Same choice of background as PlateView makes.
    const small = window.innerWidth * (window.devicePixelRatio || 1) < 1700
    const light = plate.light as WallPlate['light'] & { occlusion?: { src: string } }
    const srcs = [small && plate.background.srcSmall ? plate.background.srcSmall : plate.background.src, plate.foreground?.src, light.layer?.src, light.sun?.src, light.tint?.src, light.occlusion?.src]
    for (const src of srcs) {
      if (!src || warmedImages.has(src)) continue
      warmedImages.add(src)
      const im = new Image()
      im.decoding = 'async'
      im.src = src
    }
  })
}
type RoomEntryLike = { plate: string; variants?: { id: string; plate: string }[] }
/** The stage is wider than tall on every screen, phones too, so every screen gets the whole room: the tall phone crops
 *  (platePhone) showed nothing but wall there. PlateView picks the smaller files on a small screen. */
const plateUrl = (entry: RoomEntryLike, lightId: string) => (entry.variants?.find(x => x.id === lightId) ?? entry.variants?.[0] ?? entry).plate
/** True when the browser offers no WebGL at all (the test the stage's no-3D line has always used). */
function probeNoGl() {
  try { const c = document.createElement('canvas'); return !(c.getContext('webgl2') || c.getContext('webgl')) } catch { return true }
}
/**
 * Code the first step does not use (the room and photo views, the plain wall, the brief form, the specimen card)
 * is split from the designer's chunk. Each part loads when it is first needed, and all of them are fetched in idle
 * time once the close-up has drawn its first frame, so by the time a visitor moves on they are already here.
 */
type OnDemand<M> = { get(): M | null; load(): Promise<M> }
function onDemand<M>(load: () => Promise<M>): OnDemand<M> {
  let mod: M | null = null
  let pending: Promise<M> | null = null
  return {
    get: () => mod,
    load() {
      pending ??= load().then(m => (mod = m), e => { pending = null; throw e })
      return pending
    },
  }
}
const PLATE_VIEW = onDemand(() => import('./plate/PlateView'))
const PHOTO_WALL = onDemand(() => import('./PhotoWall'))
const FLAT_WALL = onDemand(() => import('./FlatWall'))
const BRIEF_FORM = onDemand(() => import('./TileBriefForm'))
const SPECIMEN = onDemand(() => import('./specimen'))
const SHARE_KIT = onDemand(() => import('./ShareKit'))
const ON_DEMAND: OnDemand<unknown>[] = [PLATE_VIEW, PHOTO_WALL, BRIEF_FORM, SPECIMEN, FLAT_WALL, SHARE_KIT]
/** The module once loaded (null until then). A part that cannot be loaded throws, so the designer's error
 *  boundary offers the way to reach NUMU, as when the designer's own code fails to load. */
function useOnDemand<M>(part: OnDemand<M>, want: boolean): M | null {
  const [, loaded] = useState(0)
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    if (!want || part.get()) return
    let live = true
    part.load().then(() => { if (live) loaded(n => n + 1) }, e => { if (live) setError(() => e) })
    return () => { live = false }
  }, [part, want])
  if (error) throw error
  return part.get()
}
function ChapterHeading({ title, apply }: { title: string; apply: () => () => void }) {
  return <div className="td-chapter-head"><h2>{title}</h2><Reset apply={apply} /></div>
}

export default function TileDesigner() {
  const [start] = useState(startState)
  const shared = start.kind !== 'fresh'
  const [design, setDesignRaw] = useState<TileDesign>(start.design)
  const [frameTouched, setFrameTouched] = useState(() =>
    !!start.frameTouched || start.design.shape.borderMm !== defaultFrame(start.design.shape.primary))
  const [chapter, setChapter] = useState<ChapterId>(start.step)
  const step = chapterFor(chapter).step
  const [dimensions, setDimensions] = useState<readonly [number, number]>(start.wallMm ?? PLAIN_WALL_MM)
  const [autoFit, setAutoFit] = useState(!!start.fit)
  const [mixing, setMixing] = useState(roomy)
  const [photoStep, setPhotoStep] = useState<PhotoStep>('upload')
  const [detail, setDetail] = useState(1)
  // A confirmed photo is the visitor's wall: it stays on the stage in Send.
  const [photoAction,setPhotoAction]=useState<string>(COPY.photo.looksGood)
  const wallConfirmed = photoStep === 'view' || photoStep === 'objects'
  const view = chapter === 'photo' || (chapter === 'send' && wallConfirmed) ? 'photo' : chapter === 'room' || chapter === 'send' ? 'room'
    : chapter === 'size' || (chapter === 'finish' && mixing) ? 'wall' : 'tile'
  const [visited, setVisited] = useState<Set<Step>>(() => new Set<Step>(start.visited))
  const [designer, setDesigner] = useState('')
  const [sent, setSent] = useState(false)
  // "Email me my design" (LeadCapture.tsx, flags in leadFlags.ts): offered after effort, inline, never blocking.
  const lead = useLeadOffer(design)
  const [toolsEl, setToolsEl] = useState<HTMLDivElement | null>(null)
  const [rooms, setRooms] = useState<RoomEntry[]>([])
  const [roomsFailed, setRoomsFailed] = useState(false)
  const [lastRoom, setLastRoom] = useState<string | null>(start.room)
  const [lightId, setLightId] = useState<string>(start.light)
  // The loaded plate with the URL it came from, so a render is only ever shown for the exact room, light and crop asked for.
  const [loadedPlate, setLoadedPlate] = useState<{ url: string; plate: WallPlate | null } | null>(null)
  const [photoWallMm, setPhotoWallMm] = useState<[number, number]>([3000, 2400])
  /** The loaded wall photo, re-read on entering Send and whenever the photo steps change. */
  const [photoId, setPhotoId] = useState<number | null>(null)
  const tileRef = useRef<SnapshotHandle>(null)
  const plateRef = useRef<PlateViewHandle>(null)
  const photoRef = useRef<PhotoWallHandle>(null)
  const flatRef = useRef<FlatWallHandle>(null)
  const tapFrom = useRef<{ x: number; y: number; id: number; far: boolean } | null>(null)
  const [handFull, setHandFull] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)
  // Browsers without 3D graphics get a plain line on the stage (also shown when a view reports data-failed). The
  // close-up always mounts first and makes the page's first WebGL context; only when that fails is a probe context
  // made, so a working browser never pays for a second context during the first render.
  const [noGl, setNoGl] = useState(false)
  const onNoRenderer = useCallback(() => setNoGl(probeNoGl()), [])
  // Any design change or view change ends the opening at once (role 2's useFirstLight supplies skip()).
  const intro = useFirstLight(tileRef, { finalAzimuthDeg: RESTING_LIGHT.azimuthDeg, finalElevationDeg: RESTING_LIGHT.elevationDeg, shared: !!shared })
  const introFirstFrame = intro.onFirstFrame
  // Once the close-up is on screen and the opening is over, the parts the later steps need are fetched while the
  // browser is idle, so their scripts never compete with the opening's frames.
  const framed = useRef(false)
  const fetchedParts = useRef(false)
  const introPhase = useRef(intro.phase)
  const fetchParts = useCallback(() => {
    if (fetchedParts.current || !framed.current || introPhase.current === 'playing') return
    fetchedParts.current = true
    const ric = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 200))
    ric(() => { for (const part of ON_DEMAND) part.load().catch(() => { /* loaded again when needed */ }) })
  }, [])
  useEffect(() => { introPhase.current = intro.phase; fetchParts() }, [intro.phase, fetchParts])
  const [drawn, setDrawn] = useState(false)
  const onFirstFrame = useCallback(() => {
    introFirstFrame()
    setDrawn(true)
    framed.current = true
    fetchParts()
  }, [introFirstFrame, fetchParts])
  const skipIntro = intro.skip
  const setDesign: typeof setDesignRaw = useCallback(v => { skipIntro(); setDesignRaw(v) }, [skipIntro])

  const photoChanged = useCallback((next: PhotoStep) => {
    setPhotoStep(next)
    setPhotoId(photoRef.current?.photoId() ?? null)
  }, [])

  // The rooms' pictures wait for the live tile, unless the visitor is already past its first steps.
  const wantRooms = drawn || step !== 'shape'
  useEffect(() => {
    if (!wantRooms) return
    fetch('/tile-designer/rooms/index.json').then(r => (r.ok ? r.json() : null)).then((idx: PlateIndex | null) => {
      if (idx?.format === 'numu-wall-plate-index' && Array.isArray(idx.rooms) && idx.rooms.length) setRooms(idx.rooms)
      else setRoomsFailed(true)
    }).catch(() => setRoomsFailed(true))
  }, [wantRooms])
  const roomEntry = rooms.find(r => r.id === lastRoom) ?? rooms[0]
  const roomId = roomEntry?.id ?? null
  useEffect(() => {
    const entry = rooms.find(r => r.id === roomId)
    if (!entry) return
    let cancelled = false
    const url = plateUrl(entry, lightId)
    warmPlate(url)
    loadPlate(url).then(p => { if (!cancelled) setLoadedPlate({ url, plate: p }) })
    const saveData = !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
    const others = [
      ...(entry.variants ?? []).filter(v => v.id !== lightId).map(v => plateUrl({ ...entry, variants: [v] }, v.id)),
      ...rooms.filter(r => r.id !== entry.id).map(r => plateUrl(r, lightId)),
    ]
    const ric = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1200))
    let idle = 0
    const next = () => {
      const u = others.shift()
      if (!u || cancelled) return
      warmPlate(u)
      idle = ric(next) as number
    }
    if (!saveData) idle = ric(next) as number
    return () => { cancelled = true; (window.cancelIdleCallback ?? window.clearTimeout)(idle) }
  }, [roomId, rooms, lightId])

  const { shape, size, wall } = design
  const [savedRecipe, setSavedRecipe] = useState<ShapeSpec['recipe']>()
  const [savedDrawing, setSavedDrawing] = useState<Drawing>()
  const setShape = (p: Partial<ShapeSpec>) => {
    if (shape.recipe && p.primary && p.primary !== 'custom') setSavedRecipe(shape.recipe)
    if (shape.drawing && p.primary && p.primary !== 'drawn') setSavedDrawing(shape.drawing)
    setDesign(d => ({ ...d, shape: { ...d.shape, reliefVersion: 5, ...p } }))
  }
  const chooseDrawing = (drawing: Drawing) => setShape({
    ...selectFamily(shape, 'drawn', frameTouched), secondary: null, drawing,
  })
  const changeSize = (size: SizeSpec, dims: readonly [number, number], fit: boolean, gap: number) => {
    // Rounded down to the three decimals a link keeps: rounded up, the reopened wall would be a hair too narrow for its last row.
    const jointMm = fit ? Math.floor(fitWall(size, ...dims, gap, 'fit').jointMm * 1000) / 1000 : gap
    setDimensions(dims)
    setAutoFit(fit)
    setDesign(d => ({
      ...d, size, wall: { ...d.wall, jointMm },
      shape: d.shape.drawing ? { ...d.shape, drawing: drawingAtSize(d.shape.drawing, size) } : d.shape,
    }))
  }
  const setWall = (p: Partial<WallSpec>) => setDesign(d => ({ ...d, wall: { ...d.wall, ...p } }))

  // Geometry follows the sliders a beat behind, so dragging stays smooth.
  const { settled: dDesign, preview, onInputCapture } = usePatternDrag(design)
  const { shape: dShape, size: dSize } = dDesign
  const hf = useMemo(() => buildHeightfield(dShape, dSize), [dShape, dSize])
  const solid = useTileSolid()
  const previewGeometry = useMemo(() => preview ? solid?.(preview, dSize) : null, [solid, preview, dSize])
  useEffect(() => () => previewGeometry?.dispose(), [previewGeometry])
  const geometry = useMemo(() => solid?.(hf, dSize) ?? null, [solid, hf, dSize])
  useEffect(() => () => geometry?.dispose(), [geometry])
  // Walls show many tiles at once and from further away, so they use a lighter mesh
  // (about 60% fewer triangles). The close-up and the mould check keep the full detail.
  const wallView = chapter !== 'shape' && chapter !== 'relief'
  const drawRoom = step === 'finish' || step === 'room' || step === 'send'
  const [warm, setWarm] = useState(false)
  const showForms = visited.has('room') || visited.has('send') || drawRoom || warm
  const wallGeometry = useMemo(() => (wallView ? solid?.(buildHeightfield(dShape, dSize, { cellMm: 4 }), dSize) ?? null : null), [solid, wallView, dShape, dSize])
  useEffect(() => () => wallGeometry?.dispose(), [wallGeometry])
  const wallGeo = wallGeometry ?? geometry
  // The mould check goes with the brief: in production it runs on Send only, never on a slider's critical path.
  const needMould = step === 'send' || process.env.NODE_ENV !== 'production'
  const mould = useMemo(() => (needMould ? checkMould(hf, dShape, dSize) : null), [needMould, hf, dShape, dSize])
  // Each tone's dot is a crop of a rendered tile, drawn once the Finish step is open.
  const crops = useLateFinishCrops(geometry, dSize, dShape.seed, FINISH_ORDER, step === 'finish' && mixing)

  const roomVariants = roomEntry?.variants ?? []
  const requestedPlateUrl = roomEntry ? plateUrl(roomEntry, lightId) : null
  const roomPlate = loadedPlate && loadedPlate.url === requestedPlateUrl ? loadedPlate.plate : null
  // Send waits for the render of exactly this room and light, and says so if it could not load.
  const [roomRender, setRoomRender] = useState<{ url: string | null; s: 'loading' | 'ready' | 'failed' } | null>(null)
  const roomSendState: 'waiting' | 'failed' | null = !roomId ? (roomsFailed ? 'failed' : 'waiting')
    : (loadedPlate?.url === requestedPlateUrl && loadedPlate.plate === null) || (roomRender?.url === requestedPlateUrl && roomRender.s === 'failed') ? 'failed'
    : roomPlate && roomRender?.url === requestedPlateUrl && roomRender.s === 'ready' ? null : 'waiting'
  const layout = useMemo(() => layoutWall(dSize, ...dimensions, wall.jointMm), [dSize, dimensions, wall.jointMm])
  const finishes = useMemo(() => assignFinishes(wall, layout), [wall, layout])
  const stages = useMemo(() => finishStages(wall, layout, finishes), [wall, layout, finishes])
  const roomLayout = useMemo(() => roomPlate
    ? layoutWall(dSize, roomPlate.wall.widthM * 1000, roomPlate.wall.heightM * 1000, wall.jointMm)
    : layout, [roomPlate, dSize, wall.jointMm, layout])
  const roomFinishes = useMemo(() => assignFinishes(wall, roomLayout), [wall, roomLayout])
  const roomStages = useMemo(() => finishStages(wall, roomLayout, roomFinishes), [wall, roomLayout, roomFinishes])
  const photoLayout = useMemo(() => layoutWall(dSize, ...photoWallMm, wall.jointMm), [dSize, photoWallMm, wall.jointMm])
  const photoFinishes = useMemo(() => assignFinishes(wall, photoLayout), [wall, photoLayout])
  const photoStages = useMemo(() => finishStages(wall, photoLayout, photoFinishes), [wall, photoLayout, photoFinishes])
  const tileFinish: FinishId = representativeFinish(wall)
  // The close-up settles a little after a discrete change of the tile (useSettle.ts); sliders are left out.
  useSettle(stageRef, '.td-tile-layer', [shape.primary, shape.secondary, shape.blendMode, size.outline, size.widthMm, size.heightMm, tileFinish, shape.seed].join('|'), view === 'tile')
  // Tap a tile on a wall in the Finish step to move it to the next tone; back to its pattern tone, it is no longer hand set.
  const tapOn = chapter === 'finish' && mixing
  // Left button or a touch only; a drag that travels over 6 px is never a tap, even if it comes back.
  const onStageDown = (e: ReactPointerEvent) => { tapFrom.current = tapOn && e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY, id: e.pointerId, far: false } : null }
  const onStageMove = (e: ReactPointerEvent) => {
    const from = tapFrom.current
    if (from && from.id === e.pointerId && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 6) from.far = true
  }
  const onStageCancel = () => { tapFrom.current = null }
  const onStageUp = (e: ReactPointerEvent) => {
    const from = tapFrom.current
    tapFrom.current = null
    if (!tapOn || !from || from.far || from.id !== e.pointerId || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 6) return
    if ((e.target as HTMLElement).closest('button, a, input, select, textarea, [role="slider"]')) return
    const pt = flatRef.current?.wallPointAt(e.clientX, e.clientY)
    const cell = pt ? cellAtPoint(layout, dSize, pt[0], pt[1]) : null
    if (cell) changeCell(cell)
  }
  // One rule for a tap on the wall and for the wall map (keyboard or click): the tile moves to the next tone.
  // The finish map is keyed "col,row" of this wall; hand-set tiles are stored from the middle of the wall
  // (handMap), so they keep their place when the room, the plain wall or the photo changes the wall size.
  // Each tile change keeps the hand-set tiles it replaced, so Undo takes back one change at a time.
  const handHistory = useRef<Record<string, FinishId>[]>([])
  const [handUndo, setHandUndo] = useState(0)
  const setHand = (overrides: Record<string, FinishId>) => {
    handHistory.current = [...handHistory.current.slice(-49), wall.overrides]
    setHandUndo(handHistory.current.length)
    setWall({ overrides })
  }
  const undoHand = () => {
    const prev = handHistory.current.pop()
    setHandUndo(handHistory.current.length)
    if (!prev) return
    setHandFull(false)
    setWall({ overrides: prev })
  }
  const changeCell = (cell: WallCell) => {
    const hand = handMap(layout)
    if (!hand) return
    const key = cellKey(cell.col, cell.row)
    const hk = hand.handKey(cell.col, cell.row)
    const now = finishes[key] ?? wall.finish
    const next = nextFinish(now)
    const base = assignFinishes({ ...wall, overrides: {} }, layout)[key]
    const overrides = { ...wall.overrides }
    if (next === base) delete overrides[hk]
    else {
      // A shared link and a brief carry at most MAX_OVERRIDES hand-set tiles: past that, say so instead.
      if (!(hk in overrides) && Object.keys(overrides).length >= MAX_OVERRIDES) { setHandFull(true); return }
      overrides[hk] = next
    }
    setHandFull(false)
    setHand(overrides)
  }

  const activate = (id: ChapterId) => {
    skipIntro()
    const s = chapterFor(id).step
    setChapter(id)
    setVisited(v => (v.has(s) ? v : new Set(v).add(s)))
    if (s === 'send') setPhotoId(photoRef.current?.photoId() ?? null)
  }
  const { index, track, jump, camera, jumpY } = useChapterScroll(tileRef, stageRef, start.step, activate, { size: dSize, layout, plate: roomPlate }, wallConfirmed)
  const reveal = useSendReveal(chapter === 'send', wallConfirmed, stageRef, jumpY)

  // What a link to this design carries beside it, so it opens on the same wall, room and light.
  const linkView = useMemo(() => {
    const room = rooms.length && !rooms.some(r => r.id === lastRoom) ? null : lastRoom
    const light = roomEntry?.variants && !roomEntry.variants.some(v => v.id === lightId) ? DEFAULT_LIGHT : lightId
    return cleanView({ wallMm: dimensions, fit: autoFit, room, light })
  }, [dimensions, autoFit, lastRoom, lightId, rooms, roomEntry])

  // The design, its step, its wall and its room are kept in this browser (never the photo), a beat after each change and
  // when the page is left. Nothing is kept until the visitor changes something; a fresh, untouched tile clears it.
  const kept = useRef<{ first: string | null; acted: boolean; pending: string | null; timer: number }>({ first: null, acted: false, pending: null, timer: 0 })
  useEffect(() => {
    const k = kept.current
    const entry = { design, step, visited: STEPS.filter(s => visited.has(s)), room: lastRoom, light: lightId, ...(linkView.wallMm && { wallMm: linkView.wallMm }), ...(autoFit && { fit: true }), photo: photoId !== null, sent, ...(frameTouched && { frameTouched }) }
    const now = serializeSaved(entry, 0)
    if (k.first === null) { k.first = now; return }
    if (!k.acted && now === k.first) return
    k.acted = true
    const code = encodeDesign(design)
    const linked = start.kind !== 'fresh' && new URLSearchParams(window.location.search).has('d')
    // Someone else's design, only looked at: the link keeps it, and the visitor's own draft stays where it is.
    if (start.kind === 'shared' && linked && code === encodeDesign(start.design)) { syncViewParams(linkView); return }
    if (code !== DEFAULT_CODE || step !== 'shape' || linkView.wallMm || linkView.fit) {
      k.pending = serializeSaved(entry)
      window.clearTimeout(k.timer)
      k.timer = window.setTimeout(() => { if (k.pending) writeSaved(k.pending); k.pending = null }, 300)
    } else { window.clearTimeout(k.timer); k.pending = null; clearSaved() }
    if (linked) {
      if (code !== encodeDesign(start.design)) dropShareParam()
      else syncViewParams(linkView)
    }
  }, [design, step, visited, lastRoom, lightId, photoId, sent, start, frameTouched, autoFit, linkView])
  useEffect(() => {
    const flush = () => { const k = kept.current; window.clearTimeout(k.timer); if (k.pending) writeSaved(k.pending); k.pending = null }
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); flush() }
  }, [])

  // A quiet line on a brought-back design, with Start again; after Start again, a way back. It goes once the
  // visitor changes the design or the step.
  const [notice, setNotice] = useState<'restored' | 'started' | null>(start.kind === 'restored' ? 'restored' : null)
  const noticeAt = useRef(`${encodeDesign(start.design)}|${start.step}`)
  const designCode = useMemo(() => encodeDesign(design), [design])
  useEffect(() => { if (notice && noticeAt.current !== `${designCode}|${step}`) setNotice(null) }, [designCode, step]) // eslint-disable-line react-hooks/exhaustive-deps
  const before = useRef<{ savedRecipe?: ShapeSpec['recipe']; savedDrawing?: Drawing; frameTouched: boolean; design: TileDesign; chapter: ChapterId; visited: Set<Step>; dimensions: readonly [number, number]; autoFit: boolean; mixing: boolean } | null>(null)
  const startAgain = () => {
    before.current = { savedRecipe, savedDrawing, frameTouched, design, chapter, visited, dimensions, autoFit, mixing }
    handHistory.current = []
    setHandUndo(0)
    setHandFull(false)
    setSent(false)
    setFrameTouched(false)
    setSavedRecipe(undefined)
    setSavedDrawing(undefined)
    setDesign(defaultDesign())
    setVisited(new Set<Step>(['shape']))
    noticeAt.current = `${DEFAULT_CODE}|shape`
    setNotice('started')
    clearSaved()
    dropShareParam()
    setChapter('shape')
    setAutoFit(false)
    setDimensions(PLAIN_WALL_MM)
    setMixing(false)
    jump('shape', true)
  }
  const undoStartAgain = () => {
    const b = before.current
    before.current = null
    setNotice(null)
    if (!b) return
    setFrameTouched(b.frameTouched)
    setSavedRecipe(b.savedRecipe)
    setSavedDrawing(b.savedDrawing)
    setDesign(b.design)
    setVisited(b.visited)
    setDimensions(b.dimensions)
    setAutoFit(b.autoFit)
    setMixing(b.mixing)
    jump(b.chapter, true)
  }
  const getShareLink = useCallback(() => designLink(design, window.location.origin, linkView), [design, linkView])

  // The specimen's words: the label, the step values, the card and every render's accessible name.
  const words = specimenWords(design)
  const code = useMemo(() => studyCode(dDesign), [dDesign])
  const stampWords = useMemo(() => ({ ...specimenWords(dDesign), code }), [dDesign, code])

  // The Gallery wall stands in for a room in the brief when there is no room picture to send (no room chosen, the
  // visitor's own photo without consent, or a room that failed). It is drawn off screen, only on the Send step.
  const galleryEntry = rooms.find(r => r.id === 'gallery')
  const galleryUrl = galleryEntry ? plateUrl(galleryEntry, 'day') : null
  const needGallery = step === 'send' && !!galleryUrl && (!roomId || roomSendState === 'failed')
  const PlateView = useOnDemand(PLATE_VIEW, drawRoom || warm || needGallery)?.default
  const PhotoWall = useOnDemand(PHOTO_WALL, showForms)?.default
  const FlatWall = useOnDemand(FLAT_WALL, wallView)?.default
  const TileBriefForm = useOnDemand(BRIEF_FORM, showForms)?.default
  const ShareKit = useOnDemand(SHARE_KIT, showForms)?.default
  const [galleryPlate, setGalleryPlate] = useState<WallPlate | null>(null)
  const galleryRef = useRef<PlateViewHandle>(null)
  // 'failed' ends the wait at once; only a Gallery wall that is still drawing is waited for.
  const galleryState = useRef<'loading' | 'ready' | 'failed'>('loading')
  useEffect(() => {
    if (!needGallery || !galleryUrl) return
    let cancelled = false
    galleryState.current = 'loading'
    loadPlate(galleryUrl).then(pl => { if (!cancelled) setGalleryPlate(pl) }).catch(() => { if (!cancelled) galleryState.current = 'failed' })
    return () => { cancelled = true }
  }, [needGallery, galleryUrl])
  const galleryLayout = useMemo(() => (galleryPlate ? layoutWall(dSize, galleryPlate.wall.widthM * 1000, galleryPlate.wall.heightM * 1000, wall.jointMm) : null), [galleryPlate, dSize, wall.jointMm])
  const galleryFinishes = useMemo(() => (galleryLayout ? assignFinishes(wall, galleryLayout) : {}), [galleryLayout, wall])
  const galleryStages = useMemo(() => (galleryLayout ? finishStages(wall, galleryLayout, galleryFinishes) : {}), [wall, galleryLayout, galleryFinishes])
  const announce = fill(COPY.label.announce, { name: words.name, finish: words.values.split(COPY.label.sep)[0], size: words.values.split(COPY.label.sep).slice(1).join(COPY.label.sep), code })
  const studyName = (where: string) => `${where}. ${announce}`

  // The specimen card: one tile straight on, on the card's well. Keyed by the whole design and direction (two designs
  // can share a short code), and only the current design's card is kept.
  const cardCache = useRef(new Map<string, Promise<string>>())
  const cardKey = useMemo(() => JSON.stringify([encodeDesign(dDesign), typeof document === 'undefined' ? 'ltr' : document.documentElement.dir || 'ltr']), [dDesign])
  const getCard = useCallback(() => {
    const key = cardKey
    let p = cardCache.current.get(key)
    if (!p) {
      cardCache.current.clear()
      const w = specimenWords(dDesign)
      p = (async () => {
        const { getSpecimenCard, SPECIMEN_WELL } = await SPECIMEN.load()
        const pts = tileOutline(dSize)
        const tw = Math.max(...pts.map(q => q[0])) - Math.min(...pts.map(q => q[0]))
        const th = Math.max(...pts.map(q => q[1])) - Math.min(...pts.map(q => q[1]))
        const one = layoutOne(tw, th)
        const fin = Object.fromEntries(one.cells.map(c => [`${c.col},${c.row}`, representativeFinish(dDesign.wall)])) as Record<string, FinishId>
        const long = 1600
        const solid = geometry ?? (await loadTileSolid())(hf, dSize)
        const tile = await renderWallFlat({ geometry: solid, layout: one, finishes: fin, seed: dDesign.shape.seed, // A hexagon's shadow would be cut off at the picture's edge. A square fills the picture, so it shows none either.
          noShadow: dSize.outline === 'hexagon', pxW: Math.round(tw >= th ? long : long * tw / th), pxH: Math.round(th >= tw ? long : long * th / tw), background: SPECIMEN_WELL })
        const sample = await finishSample({ geometry: solid, size: dSize, wall: dDesign.wall, seed: dDesign.shape.seed })
        return getSpecimenCard({ tile, sample, name: w.name, values: w.values, code, cacheKey: key, dir: document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr' })
      })()
      const mine = p
      cardCache.current.set(key, mine)
      mine.catch(() => { if (cardCache.current.get(key) === mine) cardCache.current.delete(key) })
    }
    return p
  }, [cardKey, code, dDesign, dSize, geometry, hf])

  const getDesignParts = useCallback(async (consentedPhotoId: number | null) => {
    // The visitor's photo, or a render of it, leaves the browser only with consent for the photo loaded now.
    const usePhoto = consentedPhotoId !== null && consentedPhotoId === photoRef.current?.photoId()
    // The specimen card is the tile image in the brief; its words and code match the label.
    const tile = await getCard()
    let roomImg: string | null = null
    if (usePhoto) roomImg = (await photoRef.current?.snapshot()) ?? null
    const pictureLayout = roomImg ? photoLayout : roomLayout
    let map = { cols: pictureLayout.cols, rows: pictureLayout.rows, cells: roomImg ? photoFinishes : roomFinishes }
    if (!roomImg && roomId && !roomSendState) roomImg = (await plateRef.current?.snapshot()) ?? null
    if (!roomImg && galleryRef.current && galleryLayout) {
      // Give the off-screen Gallery wall a moment to finish drawing.
      for (let i = 0; i < 40 && galleryState.current === 'loading'; i++) await new Promise(r => setTimeout(r, 200))
      // Read the ref again: the visitor may have left Send while this waited.
      const g = galleryRef.current
      roomImg = galleryState.current === 'ready' && g ? ((await g.snapshot()) ?? null) : null
      if (roomImg) map = { cols: galleryLayout.cols, rows: galleryLayout.rows, cells: galleryFinishes }
    }
    if (!roomImg) {
      const lay = layoutWall(size, PLAIN_WALL_MM[0], PLAIN_WALL_MM[1], wall.jointMm)
      const cells = assignFinishes(wall, lay)
      const w = specimenWords(design)
      await markFonts()
      roomImg = stampCanvas(await renderWallFlat({ geometry: wallGeo ?? (await loadTileSolid())(hf, dSize), layout: lay, finishes: cells, stages: finishStages(wall, lay, cells), light: { elevationDeg: 28 }, seed: shape.seed, pxW: 1500, pxH: 1000 }), { name: w.name, values: w.values, code: studyCode(design) })
      map = { cols: lay.cols, rows: lay.rows, cells }
    }
    const photo = usePhoto ? ((await photoRef.current?.original()) ?? null) : null
    if (usePhoto && (!photo || consentedPhotoId !== photoRef.current?.photoId())) throw new Error('The photo changed while sending')
    return {
      design,
      mould: mould ?? checkMould(hf, dShape, dSize),
      finishMap: { ...map, counts: countFinishes(map.cells) },
      images: { tile, room: roomImg },
      photo,
    }
  }, [getCard, size, wallGeo, roomId, roomSendState, wall, design, mould, hf, dShape, dSize, photoLayout, photoFinishes, roomLayout, roomFinishes, shape.seed, galleryLayout, galleryFinishes])
  // The design pack: the design and the tone counts of the wall in the room. Nothing is drawn and no picture is sent.
  const getPack = useCallback(async () => (
    { design, wall: { cols: roomLayout.cols, rows: roomLayout.rows, counts: countFinishes(roomFinishes), ...(dimensions === PLAIN_WALL_MM ? {} : { wallWidthMm: dimensions[0], wallHeightMm: dimensions[1] }) } }
  ), [design, roomLayout, roomFinishes, dimensions])

  const setControl = (id: FamilyId, key: string, v: number) =>
    setDesign(d => ({ ...d, shape: { ...d.shape, reliefVersion: 5, controls: { ...d.shape.controls, [id]: { ...defaultControls(id), ...(d.shape.controls[id] ?? {}), [key]: v } } } }))
  const roomName = (id: string | null) => rooms.find(r => r.id === id)?.name ?? ''
  const photoPlacing = view === 'photo' && photoStep === 'place'
  // The wall label: every render carries it. While corners are placed it shrinks to its study line, so it never
  // sits on a handle.
  const label = (
    <WallLabel name={words.name} values={words.values} code={code} phase={intro.phase} line={intro.line} compact={photoPlacing}
      pattern={chapter === 'send' ? (wall.arrangement === 'single' ? '' : COPY.finish.modes[wall.arrangement]) : undefined}
      designer={chapter === 'send' ? designer : undefined} />
  )

  const resume = notice && (
    <div className="td-resume" role="status">
      <p className="td-note">{notice === 'started' ? COPY.resume.started : start.photo ? `${COPY.resume.back} ${COPY.resume.photo}` : COPY.resume.back}</p>
      <button type="button" className="td-ghost" onClick={notice === 'started' ? undoStartAgain : startAgain}>{notice === 'started' ? COPY.resume.undo : COPY.resume.startAgain}</button>
    </div>
  )
  const card = { code, key: cardKey, name: words.name, values: words.values }
  const offer = (variant: 'full' | 'alt' | 'nudge') => LEAD_FLAGS.emailMyDesign && !sent && (
    <LeadCapture offer={lead} variant={variant} getPack={getPack} getCard={getCard} card={card}
      room={{ room: roomId, light: lightId }} view={linkView}
      onToBrief={variant === 'alt' ? undefined : () => jump('send')} />
  )
  const defaults = defaultDesign()
  const shapeOptions = ({ primary, secondary, blend, blendMode, controls, seed, drawing, recipe }: ShapeSpec) =>
    ({ primary, secondary, blend, blendMode, controls, seed, drawing, recipe })
  const finishOptions = ({ arrangement, finish, checker, mix, driftDirection, shuffleSeed, overrides }: WallSpec) =>
    ({ arrangement, finish, checker, mix, driftDirection, shuffleSeed, overrides })
  const resetFinish = () => {
    const history = handHistory.current
    handHistory.current = []
    setHandUndo(0)
    setHandFull(false)
    setWall(finishOptions(defaults.wall))
    return () => {
      handHistory.current = history
      setHandUndo(history.length)
      setHandFull(handFull)
      setWall(finishOptions(wall))
    }
  }
  const timeOfDay = roomVariants.length > 1 && (
    <Options label={STAGE_COPY.time} count={roomVariants.length} value={(roomVariants.find(v => v.id === lightId) ?? roomVariants[0]).name}>
      <Chips name={STAGE_COPY.time} value={lightId} onChange={setLightId}
        options={roomVariants.map(v => ({ value: v.id, label: v.name }))} />
    </Options>
  )
  const choosePhoto = () => stageRef.current?.querySelector<HTMLInputElement>('.td-drop input')?.click()
  // Only while a photo is loaded and something else is on the stage.
  const backToPhoto = photoStep !== 'upload' && view !== 'photo' && (
    <button type="button" className="td-ghost" onClick={() => jump('photo')}>{STAGE_COPY.photoTools}</button>
  )
  const confirmPhoto = chapter === 'photo' && photoStep !== 'upload' ? {
    label: photoStep==='view'?'Send this design':photoAction,
    run: () => {
      if(photoStep==='view') return jump('send')
      photoRef.current?.confirm()
    },
  } : null
  const roomFrame = roomPlate && requestedPlateUrl && wallGeo ? {
    reveal: view === 'room' && roomSendState === null ? reveal : undefined,
    url: requestedPlateUrl, plate: roomPlate, geometry: wallGeo, layout: roomLayout, finishes: roomFinishes, stages: roomStages, seed: dShape.seed, stamp: stampWords,
    detail: view === 'room' ? detail : 1,
  } : null
  // The room, its shaders and the later chapters' parts take a third of a second to set up. That happens in a quiet
  // moment of Border or Size, not in the scroll to Finish. The room made there keeps its frame while the tile is
  // still being changed, and is refreshed at the next quiet moment.
  const [readyFrame, setReadyFrame] = useState<typeof roomFrame>(null)
  const prepare = useEffectEvent(() => { setWarm(true); setReadyFrame(roomFrame) })
  const preparing = chapter === 'border' || chapter === 'size'
  useEffect(() => {
    if (!preparing) return
    let timer = 0, idle = 0
    const ric = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1))
    const later = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => { idle = ric(() => prepare()) as number }, 600)
    }
    later()
    const busy = ['scroll', 'pointermove', 'keydown', 'touchmove'] as const
    for (const e of busy) window.addEventListener(e, later, { passive: true })
    return () => {
      window.clearTimeout(timer); (window.cancelIdleCallback ?? window.clearTimeout)(idle)
      for (const e of busy) window.removeEventListener(e, later)
    }
  }, [preparing, wallGeo, roomLayout, roomFinishes, roomStages, roomPlate])
  return (
    <TileAnalytics chapter={chapter}>
    <section className="td-shell td-studio" aria-label={COPY.eyebrow}>
      <div ref={stageRef} className="td-stage" data-intro={intro.phase} data-view={view} data-mixing={chapter === 'finish' && mixing}>
        <div className={`td-viewport${tapOn ? ' is-tap' : ''}`} onPointerDown={onStageDown} onPointerMove={onStageMove}
          onPointerUp={onStageUp} onPointerCancel={onStageCancel}>
          <div className="td-canvas td-tile-layer" role="img" aria-label={studyName(COPY.views.tile)} inert={view !== 'tile'}>
            <LateCloseUp ref={tileRef} still={!shared} changed={designCode !== DEFAULT_CODE} onStillSeen={intro.skip} onFirstFrame={onFirstFrame} onNoRenderer={onNoRenderer} geometry={previewGeometry ?? geometry}
              size={dSize} finish={tileFinish} seed={dShape.seed} refine={false} handLight={chapter === 'relief'} className="td-canvas" />
          </div>
          <div className="td-canvas td-wall-layer" role="img" aria-label={studyName(COPY.views.wall)} inert={view !== 'wall'}>
            <div className="td-wall-frame">
              {FlatWall && wallView && wallGeo && layout.cells.length > 0 && (
                <FlatWall ref={flatRef} geometry={previewGeometry ?? wallGeo} layout={layout} finishes={finishes} stages={stages} seed={dShape.seed} detail={view === 'wall' ? detail : 1} className="td-canvas" />
              )}
              {layout.cells.length === 0 && <p className="td-plate-note">{STAGE_COPY.none}</p>}
            </div>
          </div>
          <div className="td-canvas td-room-layer" role="img" aria-label={studyName(roomName(roomId) || COPY.views.room)} inert={view !== 'room'}>
            <div className="td-canvas td-room-image">
              {PlateView && (drawRoom || readyFrame) && <RoomStage renderer={PlateView} plateRef={plateRef} frame={drawRoom ? roomFrame : readyFrame}
                onStatus={(url, s) => setRoomRender({ url, s })} />}
            </div>
            {roomSendState === 'failed' && <p className="td-plate-note">{STAGE_COPY.roomFailed}</p>}
          </div>
          {needGallery && galleryPlate && galleryLayout && PlateView && wallGeo && (
            <div aria-hidden="true" style={{ position: 'fixed', left: -10000, top: 0, width: 1200, height: 800, pointerEvents: 'none' }}>
              <PlateView ref={galleryRef} plate={galleryPlate} geometry={wallGeo} layout={galleryLayout} finishes={galleryFinishes} stages={galleryStages} seed={dShape.seed} stamp={stampWords}
                onStatus={st => { galleryState.current = st }} />
            </div>
          )}
          <div className={`td-canvas td-photo-layer${chapter === 'send' ? ' is-still' : ''}`} inert={view !== 'photo'}>
            {PhotoWall && <PhotoWall ref={photoRef} reveal={wallConfirmed ? reveal : undefined} stamp={stampWords} geometry={wallGeo} layout={photoLayout} finishes={photoFinishes} stages={photoStages}
              seed={dShape.seed} onWallSizeChange={(w, h) => setPhotoWallMm([w, h])} onStepChange={photoChanged}
              toolsEl={toolsEl} active={chapter==="photo"} onAction={setPhotoAction} confirmOutside detail={view === 'photo' ? detail : 1} imgLabel={studyName(COPY.views.photo)} className="td-canvas" />}
          </div>
          <p className={`td-nogl${noGl ? ' is-on' : ''}`} role="status">{COPY.noWebgl}</p>
        </div>
        {chapter==='room'&&<button type="button" className="td-primary td-try-wall" onClick={()=>jump('photo')}>Try it on your own wall</button>}
        <div className="td-study-bar">
          <div className="td-signature"><StageMark />{label}</div>
          <StageZoom stage={stageRef} tile={tileRef} camera={camera} frame={[chapter, designCode, mixing, autoFit, dimensions, roomId, lightId, photoStep, photoId, photoWallMm].join('|')} onRest={setDetail} />
        </div>
      </div>
      <div className="td-panel">
        <ChapterIndex barRef={index} active={chapter} jump={jump} sent={sent} />
        <div ref={track} className="td-track">
          {CHAPTERS.map(c => {
            return (
              <section key={c.id} data-chapter={c.id} className="td-chapter" tabIndex={-1} aria-label={c.label}
                onInputCapture={c.id === 'shape' || c.id === 'relief' || c.id === 'border' ? onInputCapture : undefined}>
                {c.id === (notice === 'started' ? 'shape' : start.step) && resume}
                {c.id === 'shape' && (
                  <>
                    <div className="td-about">
                      <GrownLoop ready={drawn && intro.phase !== 'playing'} hex={size.outline === 'hexagon'} />
                      <div>
                        <p className="td-kicker" aria-hidden="true">{COPY.title}</p>
                        <p className="td-maker">{STAGE_COPY.maker}</p>
                        <p className="td-maker">Grown from plant fibre, then dried.</p>
                        <p className="td-maker">Pick a shape and send.<span> Everything else is optional.</span></p>
                      </div>
                    </div>
                    <ChapterHeading title={COPY.shape.family} apply={() => {
                      const reset = selectFamily(shape, defaults.shape.primary, frameTouched)
                      setShape({ ...reset, ...shapeOptions(defaults.shape) })
                      return () => setShape({ ...shapeOptions(shape), ...(reset.borderMm !== undefined && { borderMm: shape.borderMm }) })
                    }} />
                    <ShapeControls frameTouched={frameTouched} shape={shape} size={size} setShape={setShape} setControl={setControl}>
                      <DrawEntry size={size} selected={shape.primary === 'drawn'} drawing={shape.primary === 'drawn' ? shape.drawing : savedDrawing}
                        choose={chooseDrawing} onClose={() => {
                          const d = new URLSearchParams(window.location.search).get('d')
                          if (d && d !== designCode) dropShareParam()
                        }} field={shape.primary === 'drawn' && dShape.drawing === shape.drawing && size === dSize ? hf : undefined}>
                        <LateCloseUp ref={null} still={false} changed onStillSeen={skipIntro} geometry={geometry}
                          size={dSize} finish={tileFinish} seed={dShape.seed} refine={false} className="td-canvas" />
                      </DrawEntry>
                      <BuildEntry size={size} shape={shape} frameTouched={frameTouched}
                        recipe={shape.recipe ?? savedRecipe} choose={recipe => {
                          if (recipe !== shape.recipe) setShape({ ...selectFamily(shape, 'custom', frameTouched), recipe })
                        }} />
                    </ShapeControls>
                    <FirstFinish />
                  </>
                )}
                {c.id === 'relief' && <>
                    <ChapterHeading title={STAGE_COPY.reliefTitle} apply={() => {
                      setShape({ depth: defaults.shape.depth, softness: defaults.shape.softness })
                      return () => setShape({ depth: shape.depth, softness: shape.softness })
                    }} />
                    <ReliefControls shape={shape} setShape={setShape} />
                </>}
                {c.id === 'border' && <>
                    <ChapterHeading title={STAGE_COPY.borderTitle} apply={() => {
                      setFrameTouched(true)
                      setShape({ borderMm: defaults.shape.borderMm })
                      return () => { setFrameTouched(frameTouched); setShape({ borderMm: shape.borderMm }) }
                    }} />
                    <BorderControls shape={shape} setShape={p => { setFrameTouched(true); setShape(p) }} />
                </>}
                {c.id === 'size' && <>
                    <ChapterHeading title={STAGE_COPY.size} apply={() => {
                      changeSize(defaults.size, PLAIN_WALL_MM, false, defaults.wall.jointMm)
                      return () => changeSize(size, dimensions, autoFit, wall.jointMm)
                    }} />
                    <SizeControls size={size} jointMm={wall.jointMm} dimensions={dimensions} autoFit={autoFit} change={changeSize} />
                    {!!shape.drawing?.strokes.length && (
                      <button type="button" className="td-ghost" onClick={() => shape.drawing && chooseDrawing(fitDrawing(shape.drawing, size))}>{DRAW_COPY.fit}</button>
                    )}
                </>}
                {c.id === 'finish' && <>
                  <ChapterHeading title={STAGE_COPY.finishTitle} apply={resetFinish} />
                    <FinishControls wall={wall} setWall={setWall} layout={layout} dSize={dSize} finishes={finishes} crops={crops}
                    mixing={mixing} setMixing={setMixing} changeCell={changeCell} handFull={handFull} handUndo={handUndo}
                    undoHand={undoHand} clearHand={() => { setHandFull(false); setHand({}) }} />
                </>}
                {c.id === 'room' && (
                  <>
                    <ChapterHeading title={COPY.views.room} apply={() => {
                      setLastRoom(null)
                      setLightId('day')
                      return () => { setLastRoom(lastRoom); setLightId(lightId) }
                    }} />
                    <div className="td-rooms">
                      {rooms.map(r => {
                        const thumb = r.variants?.find(v => v.id === lightId)?.thumb ?? r.thumb
                        return (
                          <button key={r.id} type="button" className={`td-room td-room-card${roomId === r.id ? ' is-on' : ''}`}
                            aria-pressed={roomId === r.id} onClick={() => setLastRoom(r.id)}
                            onPointerEnter={() => warmPlate(plateUrl(r, lightId))} onFocus={() => warmPlate(plateUrl(r, lightId))}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img className="td-room-thumb" src={thumb} alt="" width={96} height={64} decoding="async" />
                            <strong>{r.name}</strong>
                          </button>
                        )
                      })}
                    </div>
                    <ShareLink getLink={getShareLink} note={COPY.shareLink.roomNote} />
                    {timeOfDay}
                    <p className="td-note" role="status">{roomPlate?.mood || roomEntry?.mood}</p>
                    {LEAD_FLAGS.offerOnRoom && showForms && offer('full')}
                  </>
                )}
                {c.id === 'photo' && (
                  <>
                    {/* The way back sits beside the heading, so nothing below moves when it comes and goes. */}
                    {photoStep==='upload' && <>
                      <h2>{COPY.views.photo}</h2>
                      <button type="button" className="td-primary td-choose" onClick={choosePhoto} disabled={!PhotoWall}>Choose a photo</button>
                    </>}
                    <div className="td-tools" ref={setToolsEl} />
                  </>
                )}
                {c.id === 'send' && (
                  <>
                    {TileBriefForm && showForms && <TileBriefForm onName={setDesigner} getDesignParts={getDesignParts} getCard={getCard} card={card}
                      packLink={LEAD_FLAGS.designSheet && <PackLink design={design} room={roomId} light={lightId} view={linkView}
                        wallMm={photoWallMm} snapshot={wallConfirmed ? () => photoRef.current?.snapshot() : undefined} />}
                      photoId={photoId} photoOnWall={wallConfirmed} getThumb={() => photoRef.current?.original(240) ?? Promise.resolve(null)}
                      backToPhoto={backToPhoto} room={roomSendState} shareLink={getShareLink} view={linkView}
                      wallMm={dimensions === PLAIN_WALL_MM ? undefined : dimensions} onSent={() => setSent(true)} />}
                    {ShareKit && showForms && geometry && (
                      <ShareKit key={`${cardKey}|${photoId}|${requestedPlateUrl}`} closeUp={{ geometry, size: dSize, wall: dDesign.wall, finish: tileFinish, seed: dShape.seed }}
                        photoId={photoId} getPhoto={() => photoRef.current}
                        getRoom={() => (roomId && roomSendState !== 'failed' ? plateRef.current : galleryRef.current)}
                        roomName={roomName(roomId && roomSendState !== 'failed' ? roomId : 'gallery')}
                        {...stampWords} />
                    )}
                    {LEAD_FLAGS.offerOnSend && TileBriefForm && showForms && offer('alt')}
                  </>
                )}
                {lead.nudge && (c.id === 'shape' || c.id === 'size' || c.id === 'finish') && offer('nudge')}
                {(c.id === 'shape' || c.id === 'send') && designCode !== DEFAULT_CODE && !notice && (
                  <button type="button" className="td-restart" onClick={startAgain}>{COPY.resume.startAgain}</button>
                )}
              </section>
            )
          })}
        </div>
        <ChapterCue active={chapter} jump={jump} confirm={confirmPhoto} />
      </div>
    </section>
    </TileAnalytics>
  )
}
