import { FINISH_PHOTO_COPY as copy } from './copyRound2'
import type { FinishId } from './types'

export const FINISH_PHOTOS = [
  { id: 'ivory', file: '/tile-designer/finish/white.jpg', width: 851, height: 851, ...copy.ivory },
  { id: 'rust', file: '/tile-designer/finish/orange-visual.jpg', width: 900, height: 900, ...copy.rust },
  { id: 'dark', file: '/tile-designer/finish/brown-mature.jpg', width: 845, height: 846, ...copy.dark },
] as const satisfies readonly { id: FinishId; file: string; width: number; height: number; alt: string; name: string; caption: string }[]

// Optional higher-resolution copies of the same crops, with their native dimensions.
export const LARGE_FINISH_PHOTOS: Partial<Record<FinishId, { file: string; width: number; height: number }>> = {}
