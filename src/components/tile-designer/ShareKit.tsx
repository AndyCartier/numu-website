'use client'

/**
 * Save images (the Send step): portrait (4:5) and square (1:1) pictures of the visitor's tile, close up and in the
 * room, ready for Instagram and LinkedIn. Made in the browser from the designer's own renders, each with one
 * label and wordmark (shareImages.ts). Nothing is sent or stored: the pictures are object URLs
 * that are let go when the design changes or the step closes (TileDesigner keys this by the design and the photo).
 * The visitor's own wall photo is only used when they tick the box here, and those pictures stay on the device too.
 */
import { useEffect, useId, useRef, useState } from 'react'
import type * as T from 'three'
import { COPY as ALL, fill } from '@/lib/tile-designer/copy'
import type { FinishId, SizeSpec, WallSpec } from '@/lib/tile-designer/types'
import { finishSample } from './finishSample'
import { renderCloseUp } from './TileCloseUp'
import { makePost, markFonts, postPictureSize, toJpegBlob, type PostShape } from './shareImages'
import './share-kit.css'

const COPY = ALL.kit

type Still = { canvas: HTMLCanvasElement; focus: [number, number] }
type StillSource = { still(long: number): Promise<Still | null> }

type Props = {
  closeUp: { geometry: T.BufferGeometry; size: SizeSpec; wall: WallSpec; finish: FinishId; seed: number }
  /** The room on screen, or the Gallery wall standing in for it on Send; null while neither exists. */
  getRoom: () => StillSource | null
  roomName: string
  /** The visitor's wall (PhotoWall), only offered when a photo is loaded (photoId not null). */
  getPhoto: () => StillSource | null
  photoId: number | null
  code: string
  name: string
  values: string
}

type Item = { id: string; url: string; blob: Blob; file: string; label: string; w: number; h: number }

const SHAPES: PostShape[] = ['portrait', 'square']
const shapeWord = (s: PostShape) => (s === 'portrait' ? COPY.portrait : COPY.square)
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** A room still, waiting a moment for an off-screen Gallery wall that is still drawing. */
async function roomStill(get: () => StillSource | null): Promise<Still | null> {
  for (let i = 0; i < 40; i++) {
    const s = await get()?.still(2560)
    if (s) return s
    await new Promise(r => setTimeout(r, 200))
  }
  return null
}

export default function ShareKit({ closeUp, getRoom, roomName, getPhoto, photoId, code, name, values }: Props) {
  const id = useId()
  const [status, setStatus] = useState<'idle' | 'making' | 'ready' | 'failed'>('idle')
  const [items, setItems] = useState<Item[]>([])
  const [withPhoto, setWithPhoto] = useState(false)
  const [canShare, setCanShare] = useState(false)
  const run = useRef(0)
  const latest = useRef({ closeUp, getRoom, getPhoto, roomName, code, name, values, photoId })
  useEffect(() => { latest.current = { closeUp, getRoom, getPhoto, roomName, code, name, values, photoId } })

  // Changing the design or photo retires the previous downloads and cancels work in progress.
  useEffect(() => () => { run.current++ }, [])
  const itemsRef = useRef(items)
  useEffect(() => { itemsRef.current = items }, [items])
  useEffect(() => () => itemsRef.current.forEach(i => URL.revokeObjectURL(i.url)), [])

  async function make() {
    if (status === 'making') return
    const mine = ++run.current
    setStatus('making')
    setItems(old => { old.forEach(i => URL.revokeObjectURL(i.url)); return [] })
    const L = latest.current
    const dir = document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr'
    const label = { code: L.code, name: L.name, values: L.values, dir } as const
    const made: Item[] = []
    let published = false
    const add = async (canvas: HTMLCanvasElement, kind: string, shape: PostShape) => {
      const blob = await toJpegBlob(canvas, 0.9)
      if (!blob) return
      made.push({
        id: `${kind}-${shape}`, url: URL.createObjectURL(blob), blob, w: canvas.width, h: canvas.height,
        file: fill(COPY.file, { code: L.code, kind: slug(kind), shape }),
        label: `${kind}, ${shapeWord(shape)}`,
      })
    }
    try {
      await markFonts()
      const sample = await finishSample(L.closeUp)
      // Close up: drawn at each shape, so the tile is framed for it rather than cut from a wider frame.
      for (const shape of SHAPES) {
        const [w, h] = postPictureSize(shape)
        const still = await renderCloseUp({ ...L.closeUp, pxW: w, pxH: h })
        if (mine !== run.current) return
        await add(makePost(still, shape, { ...label, sample }), COPY.kinds.closeUp, shape)
      }
      const room = await roomStill(L.getRoom)
      if (mine !== run.current) return
      if (room) for (const shape of SHAPES) await add(makePost(room.canvas, shape, { ...label, focus: room.focus }), L.roomName || COPY.kinds.room, shape)
      // The visitor's own photo: only when ticked, for the photo loaded now.
      if (withPhoto && L.photoId !== null) {
        const photo = await L.getPhoto()?.still(2560)
        if (mine !== run.current) return
        if (photo && latest.current.photoId === L.photoId) for (const shape of SHAPES) await add(makePost(photo.canvas, shape, { ...label, focus: photo.focus }), COPY.kinds.photo, shape)
      }
      if (mine !== run.current) return
      const files = made.map(i => new File([i.blob], i.file, { type: 'image/jpeg' }))
      setCanShare(typeof navigator.canShare === 'function' && files.length > 0 && navigator.canShare({ files }))
      setItems(made)
      setStatus(made.length ? 'ready' : 'failed')
      published = true
    } catch {
      if (mine === run.current) setStatus('failed')
    } finally {
      if (!published) made.forEach(i => URL.revokeObjectURL(i.url))
    }
  }

  async function share() {
    const files = items.map(i => new File([i.blob], i.file, { type: 'image/jpeg' }))
    try { await navigator.share({ files }) } catch { /* closed by the visitor, or not allowed: the links still work */ }
  }

  return (
    <section className="td-kit" aria-labelledby={`${id}-title`} aria-busy={status === 'making'}>
      <h3 className="td-kit-title" id={`${id}-title`}>{COPY.title}</h3>
      <p className="td-note" id={`${id}-intro`}>{COPY.intro}</p>
      {photoId !== null && (
        <div className="td-check-wrap">
          <label className="td-check">
            <input type="checkbox" checked={withPhoto} onChange={e => setWithPhoto(e.currentTarget.checked)} aria-describedby={`${id}-photo`} />
            <span>{COPY.photo}</span>
          </label>
          <p className="td-note td-note-small" id={`${id}-photo`}>{COPY.photoNote}</p>
        </div>
      )}
      <div className="td-kit-actions">
        <button type="button" className="td-ghost" aria-disabled={status === 'making'} aria-describedby={`${id}-intro`} onClick={make}>
          {status === 'making' ? `${COPY.making}…` : status === 'ready' ? COPY.again : COPY.make}
        </button>
        {status === 'ready' && canShare && <button type="button" className="td-ghost" onClick={share}>{COPY.share}</button>}
      </div>
      <p className="td-sr" aria-live="polite">{status === 'making' ? `${COPY.making}…` : status === 'ready' ? COPY.ready : ''}</p>
      {status === 'failed' && <p className="td-note" role="status">{COPY.failed}</p>}
      {items.length > 0 && (
        <ul className="td-kit-grid">
          {items.map(i => (
            <li key={i.id}>
              <a className="td-kit-item" href={i.url} download={i.file}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={i.url} alt="" width={i.w} height={i.h} decoding="async" />
                <span><span className="td-sr">{COPY.save}: </span>{i.label}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
