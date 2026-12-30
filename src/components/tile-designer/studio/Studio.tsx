'use client'

/**
 * NUMU's tile studio (/design-your-tile/studio, not public): a grid of curated designs, every family and preset in
 * each finish, at a chosen size, close up or in each room and light, rendered by the designer's own views. Each
 * picture comes as a 4:5 post (1080 x 1350) and a 1:1 post (1080 x 1080) with the VISUALISATION STUDY mark, and a
 * suggested caption (captions.ts) for "Design of the week" posts. Pictures render as they scroll into view, one at
 * a time; Download all saves the ones shown, one file after another.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type * as T from 'three'
import type { FamilyDef, FamilyId, FinishId, SizeSpec, TileDesign } from '@/lib/tile-designer/types'
import { checkPlate, type PlateIndexRoom, type WallPlate } from '@/lib/tile-designer/plate'
import { FAMILIES, defaultControls, defaultDesignShape } from '@/lib/tile-designer/families'
import { buildHeightfield } from '@/lib/tile-designer/heightfield'
import { buildTileGeometry } from '@/lib/tile-designer/geometry'
import { layoutWall } from '@/lib/tile-designer/layout'
import { assignFinishes, defaultWall, finishStages } from '@/lib/tile-designer/arrangement'
import { designLink, studyCode } from '@/lib/tile-designer/share'
import { SIZE_PRESETS } from '@/lib/tile-designer/limits'
import { COPY, specimenWords } from '@/lib/tile-designer/copy'
import { designCaption } from '@/lib/tile-designer/captions'
import { sheetLink } from '@/lib/tile-designer/leadPack'
import { LEAD_FLAGS } from '@/lib/tile-designer/leadFlags'
import { SITE_URL } from '@/lib/site'
import PlateView, { type PlateViewHandle } from '../plate/PlateView'
import { renderCloseUp } from '../TileCloseUp'
import { Chips } from '../controls'
import { makePost, markFonts, postPictureSize, toJpegBlob, type PostShape } from '../shareImages'
import './studio.css'

const FINISHES: FinishId[] = ['ivory', 'rust', 'dark']
/** The sizes offered: one of each outline, and the large square. */
const SIZES = SIZE_PRESETS.filter(p => ['300 × 300', '600 × 600', '600 × 300', 'Hexagon 400'].includes(p.label))
const LIGHTS = [{ id: 'day', name: 'Day' }, { id: 'evening', name: 'Evening' }, { id: 'night', name: 'Night' }]

type Scene = { kind: 'closeUp' } | { kind: 'room'; room: PlateIndexRoom; lightId: string }
type Item = { key: string; family: FamilyDef; preset: FamilyDef['presets'][number]; finish: FinishId; size: SizeSpec; scene: Scene; design: TileDesign }
type Result = { portrait: string; square: string; caption: string; link: string; sheet: string | null; code: string } | { failed: true }

function designFor(family: FamilyDef, preset: FamilyDef['presets'][number], finish: FinishId, size: SizeSpec): TileDesign {
  return {
    v: 3,
    shape: { ...defaultDesignShape(), primary: family.id, secondary: null, blend: 0.5, blendMode: 'fade', controls: { [family.id]: { ...defaultControls(family.id), ...preset.controls } }, depth: 0.6, softness: 0.35, seed: 1 },
    size: { ...size },
    wall: { ...defaultWall(), finish },
  }
}
const sizeKey = (s: SizeSpec) => `${s.outline}-${s.widthMm}x${s.heightMm}`
const plateUrlFor = (room: PlateIndexRoom, lightId: string) => (room.variants?.find(v => v.id === lightId) ?? room.variants?.[0] ?? room).plate

const plates = new Map<string, Promise<WallPlate | null>>()
function loadPlate(url: string) {
  let p = plates.get(url)
  if (!p) {
    p = fetch(url).then(r => (r.ok ? r.json() : null)).then(j => (j && checkPlate(j).length === 0 ? (j as WallPlate) : null)).catch(() => null)
    plates.set(url, p)
  }
  return p
}

type RoomJob = { id: number; plate: WallPlate; geometry: T.BufferGeometry; layout: ReturnType<typeof layoutWall>; finishes: Record<string, FinishId>; stages: Record<string, number>; seed: number }

export default function Studio() {
  const [rooms, setRooms] = useState<PlateIndexRoom[]>([])
  const [family, setFamily] = useState<FamilyId | 'all'>('all')
  const [finish, setFinish] = useState<FinishId | 'all'>('all')
  const [sizeIdx, setSizeIdx] = useState(0)
  const [sceneId, setSceneId] = useState<string>('closeUp')
  const [lightId, setLightId] = useState('day')
  const [results, setResults] = useState<Map<string, Result>>(() => new Map())
  const [batch, setBatch] = useState<{ done: number; total: number } | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  useEffect(() => {
    fetch('/tile-designer/rooms/index.json').then(r => (r.ok ? r.json() : null)).then(idx => { if (idx?.format === 'numu-wall-plate-index') setRooms(idx.rooms) }).catch(() => {})
  }, [])

  const size = SIZES[sizeIdx] ?? SIZES[0]
  const room = rooms.find(r => r.id === sceneId) ?? null
  const items = useMemo<Item[]>(() => {
    const scene: Scene | null = sceneId === 'closeUp' ? { kind: 'closeUp' } : room ? { kind: 'room', room, lightId } : null
    if (!scene) return []
    const sz: SizeSpec = { outline: size.outline, widthMm: size.widthMm, heightMm: size.outline === 'hexagon' ? size.widthMm : size.heightMm }
    const out: Item[] = []
    for (const f of FAMILIES) {
      if (family !== 'all' && f.id !== family) continue
      for (const p of f.presets) for (const fin of FINISHES) {
        if (finish !== 'all' && fin !== finish) continue
        const key = [f.id, p.name, fin, sizeKey(sz), scene.kind === 'closeUp' ? 'close' : `${scene.room.id}-${scene.lightId}`].join('|')
        out.push({ key, family: f, preset: p, finish: fin, size: sz, scene, design: designFor(f, p, fin, sz) })
      }
    }
    return out
  }, [family, finish, size, sceneId, room, lightId])

  // Geometry per shape and size: the full mesh for the close-up, the lighter wall mesh for rooms (as the designer).
  const geoms = useRef(new Map<string, { full?: T.BufferGeometry; wall?: T.BufferGeometry }>())
  const geometryFor = (d: TileDesign, kind: 'full' | 'wall') => {
    const k = `${d.shape.primary}|${JSON.stringify(d.shape.controls)}|${sizeKey(d.size)}`
    let g = geoms.current.get(k)
    if (!g) { g = {}; geoms.current.set(k, g) }
    if (!g[kind]) g[kind] = buildTileGeometry(buildHeightfield(d.shape, d.size, kind === 'wall' ? { cellMm: 4 } : undefined), d.size)
    return g[kind]!
  }
  useEffect(() => () => { for (const g of geoms.current.values()) { g.full?.dispose(); g.wall?.dispose() } }, [])

  // The room renderer: one PlateView off screen, given one job at a time.
  const plateRef = useRef<PlateViewHandle>(null)
  const [roomJob, setRoomJob] = useState<RoomJob | null>(null)
  const committed = useRef(0)
  useEffect(() => { committed.current = roomJob?.id ?? 0 }, [roomJob])
  const jobId = useRef(0)
  const roomStill = async (plate: WallPlate, geometry: T.BufferGeometry, d: TileDesign) => {
    const layout = layoutWall(d.size, plate.wall.widthM * 1000, plate.wall.heightM * 1000, d.wall.jointMm)
    const id = ++jobId.current
    const finishes = assignFinishes(d.wall, layout)
    setRoomJob({ id, plate, geometry, layout, finishes, stages: finishStages(d.wall, layout, finishes), seed: d.shape.seed })
    for (let i = 0; i < 150; i++) {
      await new Promise(r => setTimeout(r, 100))
      if (committed.current !== id) continue
      const s = await plateRef.current?.still(2560)
      if (s) return s
    }
    return null
  }

  // One render at a time, in the order asked for, for the cards shown now.
  const queue = useRef<Item[]>([])
  const shown = useRef(new Set<string>())
  useEffect(() => { shown.current = new Set(items.map(i => i.key)) }, [items])
  const asked = useRef(new Set<string>())
  const waiters = useRef(new Map<string, (() => void)[]>())
  const working = useRef(false)
  const resultsRef = useRef(results)
  useEffect(() => { resultsRef.current = results }, [results])
  const urls = useRef<string[]>([])
  useEffect(() => () => urls.current.forEach(u => URL.revokeObjectURL(u)), [])

  const work = useCallback(async () => {
    if (working.current) return
    working.current = true
    await markFonts()
    while (queue.current.length) {
      const it = queue.current.shift()!
      // A card from an earlier filter: let it go, so it is asked for again if it comes back.
      if (!shown.current.has(it.key)) {
        asked.current.delete(it.key)
        waiters.current.get(it.key)?.forEach(f => f())
        waiters.current.delete(it.key)
        continue
      }
      let result: Result = { failed: true }
      try {
        const code = studyCode(it.design)
        const label = { ...specimenWords(it.design), code }
        const posts: Partial<Record<PostShape, string>> = {}
        const put = async (canvas: HTMLCanvasElement, shape: PostShape) => {
          const blob = await toJpegBlob(canvas, 0.92)
          if (!blob) return
          const u = URL.createObjectURL(blob)
          urls.current.push(u)
          posts[shape] = u
        }
        if (it.scene.kind === 'closeUp') {
          for (const shape of ['portrait', 'square'] as PostShape[]) {
            const [w, h] = postPictureSize(shape)
            const c = await renderCloseUp({ geometry: geometryFor(it.design, 'full'), size: it.size, finish: it.finish, seed: it.design.shape.seed, pxW: w, pxH: h })
            await put(makePost(c, shape, label), shape)
          }
        } else {
          const plate = await loadPlate(plateUrlFor(it.scene.room, it.scene.lightId))
          const s = plate ? await roomStill(plate, geometryFor(it.design, 'wall'), it.design) : null
          if (s) for (const shape of ['portrait', 'square'] as PostShape[]) await put(makePost(s.canvas, shape, { ...label, focus: s.focus }), shape)
        }
        if (posts.portrait && posts.square) {
          const scene = it.scene.kind === 'closeUp' ? { kind: 'closeUp' as const } : { kind: 'room' as const, roomId: it.scene.room.id, roomName: it.scene.room.name, lightId: it.scene.lightId }
          result = { portrait: posts.portrait, square: posts.square, code, caption: designCaption({ design: it.design, preset: it.preset.name, scene, code }), link: designLink(it.design, SITE_URL), sheet: LEAD_FLAGS.designSheet ? sheetLink(it.design, '', it.scene.kind === 'room' ? { room: it.scene.room.id, light: it.scene.lightId } : undefined) : null }
        }
      } catch { /* shown as failed */ }
      setResults(m => new Map(m).set(it.key, result))
      resultsRef.current = new Map(resultsRef.current).set(it.key, result)
      waiters.current.get(it.key)?.forEach(f => f())
      waiters.current.delete(it.key)
    }
    working.current = false
  }, [])

  const ask = useCallback((it: Item) => {
    if (asked.current.has(it.key)) return
    asked.current.add(it.key)
    queue.current.push(it)
    work()
  }, [work])
  const ready = (it: Item) => new Promise<void>(res => {
    if (resultsRef.current.has(it.key)) return res()
    const list = waiters.current.get(it.key) ?? []
    list.push(res)
    waiters.current.set(it.key, list)
    ask(it)
  })

  async function downloadAll() {
    if (batch) return
    setBatch({ done: 0, total: items.length })
    for (let i = 0; i < items.length; i++) {
      const it = items[i]
      await ready(it)
      const r = resultsRef.current.get(it.key)
      if (r && !('failed' in r)) {
        for (const shape of ['portrait', 'square'] as PostShape[]) {
          const a = document.createElement('a')
          a.href = r[shape]
          a.download = fileName(it, r.code, shape)
          a.click()
          await new Promise(res => setTimeout(res, 350))
        }
      }
      setBatch({ done: i + 1, total: items.length })
    }
    setBatch(null)
  }

  async function copy(text: string, id: string) {
    try { await navigator.clipboard.writeText(text); setCopied(id); window.setTimeout(() => setCopied(c => (c === id ? null : c)), 2000) } catch { /* select the text by hand */ }
  }

  const sceneOptions = [{ value: 'closeUp', label: COPY.views.tile }, ...rooms.map(r => ({ value: r.id, label: r.name }))]
  return (
    <div className="td-studio">
      <header className="td-studio-head">
        <h1 className="td-studio-title">Tile studio</h1>
        <p className="td-note">For NUMU&apos;s own posts. Every picture is a render, marked as a visualisation study, as a 4:5 and a 1:1 post. Captions are suggestions to check before posting.</p>
      </header>
      <div className="td-studio-filters">
        <Chips<FamilyId | 'all'> label="Shape" small value={family} onChange={setFamily} options={[{ value: 'all', label: 'All' }, ...FAMILIES.map(f => ({ value: f.id, label: f.name }))]} />
        <Chips<FinishId | 'all'> label="Finish" small value={finish} onChange={setFinish} options={[{ value: 'all', label: 'All' }, ...FINISHES.map(f => ({ value: f, label: COPY.finish.names[f] }))]} />
        <Chips<number> label="Size" small value={sizeIdx} onChange={setSizeIdx} options={SIZES.map((s, i) => ({ value: i, label: s.label }))} />
        <Chips<string> label="Scene" small value={sceneId} onChange={setSceneId} options={sceneOptions} />
        {sceneId !== 'closeUp' && <Chips<string> label="Light" small value={lightId} onChange={setLightId} options={LIGHTS.map(l => ({ value: l.id, label: l.name }))} />}
      </div>
      <div className="td-studio-bar">
        <p className="td-note" role="status">{batch ? `Saving ${batch.done} of ${batch.total}` : `${items.length} designs shown`}</p>
        <button type="button" className="td-ghost" aria-disabled={!!batch || !items.length} onClick={() => { if (!batch && items.length) downloadAll() }}>Download all shown</button>
      </div>
      <ul className="td-studio-grid">
        {items.map(it => <Card key={it.key} item={it} result={results.get(it.key)} ask={ask} copy={copy} copied={copied} />)}
      </ul>
      {roomJob && (
        <div aria-hidden="true" style={{ position: 'fixed', left: -10000, top: 0, width: 1200, height: 800, pointerEvents: 'none' }}>
          <PlateView ref={plateRef} plate={roomJob.plate} geometry={roomJob.geometry} layout={roomJob.layout} finishes={roomJob.finishes} stages={roomJob.stages} seed={roomJob.seed} />
        </div>
      )}
    </div>
  )
}

function fileName(it: Item, code: string, shape: PostShape) {
  const scene = it.scene.kind === 'closeUp' ? 'close-up' : `${it.scene.room.id}-${it.scene.lightId}`
  return `numu-${it.family.id}-${it.preset.name.toLowerCase()}-${it.finish}-${sizeKey(it.size)}-${scene}-${shape === 'portrait' ? '4x5' : '1x1'}-${code}.jpg`
}

function Card({ item, result, ask, copy, copied }: { item: Item; result?: Result; ask: (it: Item) => void; copy: (t: string, id: string) => void; copied: string | null }) {
  const ref = useRef<HTMLLIElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || result) return
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { ask(item); io.disconnect() } }, { rootMargin: '400px' })
    io.observe(el)
    return () => io.disconnect()
  }, [item, result, ask])
  const title = `${item.family.name}, ${item.preset.name}`
  const ok = result && !('failed' in result) ? result : null
  return (
    <li ref={ref} className="td-studio-card">
      {ok
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={ok.portrait} alt={`${title}, ${COPY.finish.names[item.finish]}. Visualisation study ${ok.code}.`} width={1080} height={1350} decoding="async" />
        : <div className="td-studio-wait" role="img" aria-label={result ? 'Could not render' : 'Rendering'}><span>{result ? 'Could not render' : 'Rendering'}</span></div>}
      <p className="td-studio-name">{title}<span>{COPY.finish.names[item.finish]}</span></p>
      {ok && (
        <>
          <p className="td-studio-caption">{ok.caption}</p>
          <div className="td-studio-actions">
            <a className="td-chip" href={ok.portrait} download={fileName(item, ok.code, 'portrait')}>Save 4:5</a>
            <a className="td-chip" href={ok.square} download={fileName(item, ok.code, 'square')}>Save 1:1</a>
            <button type="button" className="td-chip" onClick={() => copy(ok.caption, `c-${item.key}`)}>{copied === `c-${item.key}` ? 'Caption copied' : 'Copy caption'}</button>
            <button type="button" className="td-chip" onClick={() => copy(ok.link, `l-${item.key}`)}>{copied === `l-${item.key}` ? 'Link copied' : 'Copy link'}</button>
            {ok.sheet && <a className="td-chip" href={ok.sheet} target="_blank" rel="noopener">Open sheet</a>}
          </div>
        </>
      )}
    </li>
  )
}
