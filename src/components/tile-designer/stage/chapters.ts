import { COPY } from '@/lib/tile-designer/copy'
import { STAGE_COPY } from '@/lib/tile-designer/copyRound2'
import type { SavedStep } from '@/lib/tile-designer/saved'

export const CHAPTERS = [
  { id: 'shape', step: 'shape', label: COPY.steps.shape },
  { id: 'relief', step: 'shape', label: STAGE_COPY.relief },
  { id: 'border', step: 'shape', label: STAGE_COPY.border },
  { id: 'size', step: 'size', label: STAGE_COPY.size },
  { id: 'finish', step: 'finish', label: COPY.steps.finish },
  { id: 'room', step: 'room', label: COPY.views.room },
  { id: 'photo', step: 'room', label: COPY.views.photo },
  { id: 'send', step: 'send', label: COPY.steps.send },
] as const satisfies readonly { id: string; step: SavedStep; label: string }[]

export type Chapter = typeof CHAPTERS[number]
export type ChapterId = Chapter['id']
export const steps = Array.from(new Set(CHAPTERS.map(c => c.step)))
export const chapterFor = (id: ChapterId) => CHAPTERS.find(c => c.id === id)!
