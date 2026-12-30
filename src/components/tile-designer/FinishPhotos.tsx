import { Options } from './Options'
import Image from 'next/image'
import { useId, useRef, useSyncExternalStore } from 'react'
import { FINISH_PHOTO_COPY as copy } from '@/lib/tile-designer/copyRound2'
import { FINISH_PHOTOS, LARGE_FINISH_PHOTOS } from '@/lib/tile-designer/finishPhotos'
import type { FinishId } from '@/lib/tile-designer/types'
import { useMayLoad } from './load/firstPictures'
import './finish-photos.css'

type Props = {
  value: FinishId
  onChange: (f: FinishId) => void
  className?: string
}

function watchDensity(update: () => void) {
  window.addEventListener('resize', update)
  return () => window.removeEventListener('resize', update)
}

const density = () => Math.max(1, window.devicePixelRatio || 1)

/** A plain plate of the photo's own size and average tone, in the HTML itself, until the photo may load. */
const TONE: Record<FinishId, string> = { ivory: '#d1cdc1', rust: '#b9a184', dark: '#7e6554' }
const plate = (id: FinishId, width: number, height: number) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${TONE[id]}"/></svg>`)}`

export function FinishImage({ id, large = false, wait = false }: { id: FinishId; large?: boolean; wait?: boolean }) {
  const ratio = useSyncExternalStore(watchDensity, density, () => 3)
  const crop = FINISH_PHOTOS.find(photo => photo.id === id)!
  const { file, width, height } = (large && LARGE_FINISH_PHOTOS[id]) || crop
  return <Image src={wait ? plate(id, width, height) : file} width={width} height={height} alt={crop.alt} unoptimized loading="eager"
    style={{ maxInlineSize: Math.floor(width / ratio) }} />
}

export default function FinishPhotos({ value, onChange, className }: Props) {
  const group = useId()
  const box = useRef<HTMLFieldSetElement>(null)
  const wait = !useMayLoad(box)
  return (
    <fieldset ref={box} data-lightbox="off" className={`td-finish-photos ${className ?? ''}`} aria-describedby={`${group}-note`}>
      <legend>{copy.legend}</legend>
      <div className="td-finish-photos-list">
        {FINISH_PHOTOS.map(({ id, name, caption }) => (
          <label key={id}>
            <FinishImage id={id} wait={wait} />
            <input
              type="radio"
              name={group}
              value={id}
              checked={value === id}
              onChange={() => onChange(id)}
              aria-label={caption}
            />
            <span aria-hidden="true">{name}</span>
          </label>
        ))}
      </div>
      <p id={`${group}-note`}>{copy.note}</p>
      <Options label="Larger picture" count={1} value={FINISH_PHOTOS.find(f => f.id === value)!.name} initial={false}>
        <div className="td-finish-detail">
        <FinishImage id={value} large wait={wait} />
        </div>
      </Options>
    </fieldset>
  )
}
