'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { checkPlate, type PlateIndex, type PlateIndexRoom, type WallPlate } from '@/lib/tile-designer/plate'
import { COPY, fill, specimenWords } from '@/lib/tile-designer/copy'
import { FINISH_PHOTO_COPY, PACK_COPY as P, STAGE_COPY } from '@/lib/tile-designer/copyRound2'
import { studyCode } from '@/lib/tile-designer/share'
import { packFacts, toneCounts } from '@/lib/tile-designer/leadPack'
import { VISUALISATION_TAG, type TileDesign } from '@/lib/tile-designer/types'
import { fitWall, layoutWall, PLAIN_WALL_MM } from '@/lib/tile-designer/layout'
import { assignFinishes, countFinishes, finishStages, FINISH_ORDER, representativeFinish } from '@/lib/tile-designer/arrangement'
import { buildHeightfield } from '@/lib/tile-designer/heightfield'
import { buildTileGeometry } from '@/lib/tile-designer/geometry'
import { FinishImage } from '../FinishPhotos'
import PlateView, { type PlateViewHandle } from '../plate/PlateView'
import { renderWallFlat } from '../TileCloseUp'
import { stampCanvas } from '../stamp'
import { CLOSE_UP_LIGHT } from '../tileField'
import { renderProducts } from './renderProducts'
import Dimensions from './Dimensions'

const S = COPY.sheet
type Room = { name: string; light: string; plate: WallPlate } | null
type Picture = { url: string; wallMm: readonly [number, number]; caption: string; photo?: boolean }
type Products = Awaited<ReturnType<typeof renderProducts>>

async function loadRoom(roomId: string | null, lightId: string | null): Promise<Room> {
  const idx = await fetch('/tile-designer/rooms/index.json').then(r => (r.ok ? r.json() : null)).catch(() => null) as PlateIndex | null
  if (idx?.format !== 'numu-wall-plate-index' || !Array.isArray(idx.rooms) || !idx.rooms.length) return null
  // The Gallery wall is the designer's stand-in, not a room: it is used only when asked for by name.
  const rooms = idx.rooms as PlateIndexRoom[]
  const entry = rooms.find(r => r.id === roomId) ?? rooms.find(r => r.id !== 'gallery') ?? rooms[0]
  const variant = entry.variants?.find(v => v.id === lightId) ?? entry.variants?.[0] ?? null
  const url = variant?.plate ?? entry.plate
  const plate = await fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null)
  if (!plate || checkPlate(plate).length) return null
  return { name: entry.name, light: variant?.name ?? '', plate: plate as WallPlate }
}

function localPhoto(signal: AbortSignal): Promise<Picture | null> {
  const parent: Window | null = window.opener
  if (!parent || parent.closed || new URL(document.referrer || location.href).origin !== location.origin) return Promise.resolve(null)
  return new Promise(resolve => {
    const timeout = window.setTimeout(() => finish(null), 4000)
    function finish(photo: Picture | null) {
      window.clearTimeout(timeout)
      window.removeEventListener('message', receive)
      resolve(photo)
    }
    function receive(event: MessageEvent) {
      if (event.origin !== location.origin || event.source !== parent) return
      const { url, wallMm } = event.data ?? {}
      if (typeof url === 'string' && url.startsWith('data:image/jpeg;base64,') &&
        Array.isArray(wallMm) && wallMm.length === 2 && wallMm.every(mm => Number.isFinite(mm) && mm > 0 && mm <= 12000)) {
        finish({ url, wallMm: [wallMm[0], wallMm[1]], caption: P.photo, photo: true })
      } else finish(null)
    }
    window.addEventListener('message', receive)
    signal.addEventListener('abort', () => finish(null), { once: true })
    parent.postMessage(location.pathname + location.search, location.origin)
  })
}

function Page({ index, code, title, children }: { index: number; code: string; title: string; children: ReactNode }) {
  return (
    <section className="tds-sheet">
      {index === 1 ? <h1 className="sr-only">{title}</h1> : (
        <>
          <header className="tds-line"><span>NUMU · {VISUALISATION_TAG}</span><span>{code}</span></header>
          <h2>{title}</h2>
        </>
      )}
      <div className="tds-body">{children}</div>
      <footer className="tds-line"><span>{index === 1 ? COPY.title : P.title}</span><span>0{index} / 06</span></footer>
    </section>
  )
}

function Still({ url, alt }: { url: string; alt: string }) {
  // Canvas exports stay in this document.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt} />
}

function Manual({ design, link, products, picture }: { design: TileDesign; link: string; products: Products; picture: Picture }) {
  const { size, wall, shape } = design
  const code = studyCode(design)
  const words = specimenWords(design)
  const finish = COPY.finish.names[representativeFinish(wall)]
  const { wallMm, caption } = picture
  const layout = layoutWall(size, ...wallMm, wall.jointMm)
  const counts = countFinishes(assignFinishes(wall, layout))
  const { tileCount, tiledAreaM2 } = fitWall(size, ...wallMm, wall.jointMm)
  const wallSize = fill(STAGE_COPY.wallSize, { w: Math.round(wallMm[0]), h: Math.round(wallMm[1]) })
  const mm = (value: number) => fill(STAGE_COPY.millimetres, { n: Number(value.toFixed(2)) })
  const depth = mm(Number(products.depth.toFixed(1)))
  const facts = packFacts(design).filter(([label]) => [S.outline, S.size, S.finish, S.pattern].some(key => key === label))
  const rows = [
    ...facts, [P.depth, depth], [STAGE_COPY.border, mm(shape.borderMm)], [STAGE_COPY.gap, mm(wall.jointMm)],
    [S.wall, wallSize], [P.count, String(tileCount)], [P.area, `${tiledAreaM2.toFixed(2)} m²`],
  ]
  return (
    <article className="tds-manual">
      <Page index={1} code={code} title={COPY.title}>
        <figure className="tds-cover">
          <Still url={products.cover} alt={`${words.name}, ${words.values}, ${VISUALISATION_TAG} ${code}`} />
        </figure>

      </Page>
      <Page index={2} code={code} title={P.finishes}>
        <p>{words.name} · {facts.find(([key]) => key === S.size)?.[1]}</p>
        <div className="tds-trio">
          {FINISH_ORDER.map(id => (
            <figure key={id}>
              <Still url={products.samples[id]} alt={`${words.name}, ${COPY.finish.names[id]}`} />
              <figcaption>{COPY.finish.names[id]}</figcaption>
            </figure>
          ))}
        </div>
        <h3>{P.samples}</h3>
        <div className="tds-trio tds-photos">
          {FINISH_ORDER.map(id => <FinishImage id={id} key={id} large />)}
        </div>
        <p className="tds-note">{FINISH_PHOTO_COPY.note}</p>
      </Page>
      <Page index={3} code={code} title={P.detail}>
        <p>{words.name} · {finish}</p>
        <figure className="tds-detail">
          <Still url={products.detail} alt={`${P.detail}, ${words.name}, ${finish}`} />
          <figcaption>{P.depth} {depth} · {STAGE_COPY.border} {mm(shape.borderMm)}</figcaption>
        </figure>
      </Page>
      <Page index={4} code={code} title={P.room}>
        <p>{caption} · {wallSize}</p>
        <figure className="tds-room">
          <Still url={picture.url} alt={`${caption}. ${words.name}, ${words.values}`} />
        </figure>
        <dl>
          {[[S.finish, toneCounts(counts) || STAGE_COPY.none], [P.count, String(tileCount)], [P.area, `${tiledAreaM2.toFixed(2)} m²`], [STAGE_COPY.gap, mm(wall.jointMm)]]
            .map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
        </dl>
        {picture.photo && <p className="tds-note">{P.privacy}</p>}
      </Page>
      <Page index={5} code={code} title={P.spec}>
        <Dimensions size={size} field={products.field} depth={products.depth} />
        <dl>{rows.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
        <p className="tds-note">{P.specNote}</p>
      </Page>
      <Page index={6} code={code} title={P.next}>
        <div className="tds-next">
          <p>{P.instructions}</p>
          <p>{P.review}</p>
          <a href={link}>{P.reopen}</a>
        </div>
        <figure className="tds-last">
          <Still url={products.samples[representativeFinish(wall)]} alt="" />
          <figcaption>{COPY.title} · www.numu.bio</figcaption>
        </figure>
        <div className="tds-url">
          <h3>{S.linkLabel}</h3>
          <a href={link}>{link.length < 640 ? link : `${link.split('?')[0]} · ${code}`}</a>
        </div>
        <p className="tds-note">{S.note}</p>
      </Page>
    </article>
  )
}

type Props = { design: TileDesign; encoded: string; link: string; room?: string; light?: string }

export default function SheetImages({ design, encoded, link, room: roomId, light }: Props) {
  const [products, setProducts] = useState<Products | null>(null)
  const [picture, setPicture] = useState<Picture | null>(null)
  const [room, setRoom] = useState<Room | 'loading'>('loading')
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)
  const handle = useRef<PlateViewHandle>(null)
  const { shape, size, wall } = design

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const fail = () => { if (!signal.aborted) setFailed(true) }
    localPhoto(signal).then(async photo => {
      if (signal.aborted) return
      if (photo) setPicture(photo)
      else {
        const selected = await loadRoom(roomId ?? null, light ?? null)
        if (!signal.aborted) setRoom(selected)
      }
    }).catch(fail)
    renderProducts(design, signal).then(result => { if (!signal.aborted) setProducts(result) }).catch(fail)
    return () => controller.abort()
  }, [design, roomId, light])

  const geometry = useMemo(() => room !== 'loading' && products && !picture
    ? buildTileGeometry(buildHeightfield(shape, size, { cellMm: 4 }), size) : null, [room, shape, size, products, picture])
  useEffect(() => () => geometry?.dispose(), [geometry])

  useEffect(() => {
    if (room !== null || !geometry) return
    let alive = true
    const layout = layoutWall(size, ...PLAIN_WALL_MM, wall.jointMm)
    const finishes = assignFinishes(wall, layout)
    renderWallFlat({ geometry, layout, finishes, stages: finishStages(wall, layout, finishes), light: CLOSE_UP_LIGHT,
      seed: shape.seed, pxW: 1500, pxH: 1000 }).then(canvas => {
      if (alive) setPicture({ url: stampCanvas(canvas, { ...specimenWords(design), code: studyCode(design) }), wallMm: PLAIN_WALL_MM, caption: S.plainCaption })
    }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [room, geometry, size, wall, shape.seed, design])

  useEffect(() => {
    if (!products || !picture) return
    const images = Array.from(document.querySelectorAll<HTMLImageElement>('.tds-manual img'))
    Promise.all([document.fonts.ready, ...images.map(img => img.decode())]).then(() => setReady(true), () => setFailed(true))
  }, [products, picture])

  const plate = room && room !== 'loading' ? room.plate : null
  const layout = useMemo(() => plate ? layoutWall(size, plate.wall.widthM * 1000, plate.wall.heightM * 1000, wall.jointMm) : null,
    [plate, size, wall.jointMm])
  const finishes = useMemo(() => layout ? assignFinishes(wall, layout) : {}, [wall, layout])
  const stages = useMemo(() => layout ? finishStages(wall, layout, finishes) : {}, [wall, layout, finishes])

  return (
    <>
      <div className="tds-bar">
        <Link className="tds-btn" href={`/design-your-tile?d=${encoded}`}>{S.back}</Link>
        <button className="tds-btn tds-btn-primary" disabled={!ready} onClick={() => window.print()}>{S.print}</button>
      </div>
      {!ready && <p role="status">{failed ? P.unavailable : S.rendering}</p>}
      {products && picture && <Manual design={design} products={products} picture={picture} link={link} />}
      {geometry && layout && room && room !== 'loading' && (
        <div className="tds-offscreen" aria-hidden="true">
          <PlateView ref={handle} geometry={geometry} plate={room.plate} layout={layout}
            finishes={finishes} stages={stages} seed={shape.seed} stamp={{ ...specimenWords(design), code: studyCode(design) }}
            onStatus={status => {
              if (status === 'failed') setRoom(null)
              if (status !== 'ready') return
              handle.current?.snapshot().then(url => {
                if (!url) return setRoom(null)
                const caption = room.light ? fill(S.roomCaption, { room: room.name, light: room.light.toLowerCase() }) : room.name
                setPicture({ url, wallMm: [layout.wallWidthMm, layout.wallHeightMm], caption })
              }).catch(() => setRoom(null))
            }} />
        </div>
      )}
    </>
  )
}
