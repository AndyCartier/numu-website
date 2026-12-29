import Image from 'next/image'
import { FINISH_PHOTO_COPY as copy } from '@/lib/tile-designer/copyRound2'
import { FINISH_PHOTOS } from '@/lib/tile-designer/finishPhotos'

/** One real finish photo on the first screen, small and below the shape choices. */
export default function FirstFinish() {
  const { file, width, height, alt } = FINISH_PHOTOS[0]
  return (
    <figure data-lightbox="off" style={{ display: 'flex', alignItems: 'center', gap: 12, margin: 0 }}>
      <Image src={file} width={width} height={height} alt={alt} unoptimized loading="lazy" style={{ inlineSize: 48, blockSize: 48, objectFit: 'cover' }} />
      <figcaption style={{ fontSize: 12, lineHeight: '17px', color: 'var(--td-ink)' }}>{copy.first}</figcaption>
    </figure>
  )
}
