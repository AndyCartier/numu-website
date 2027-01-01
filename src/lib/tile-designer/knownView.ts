import roomIndex from '../../../public/tile-designer/rooms/index.json' with { type: 'json' }
import { cleanView, type LinkView } from './linkView'

/** The view a form sent, for a link the server writes: only a room we have, and a light that room has. */
export function knownView(raw: unknown): LinkView {
  const { room, light, ...wall } = cleanView(raw)
  const entry = roomIndex.rooms.find(r => r.id === room)
  return {
    ...wall, ...(entry && { room }),
    ...((entry ?? roomIndex.rooms[0])?.variants.some(v => v.id === light) && { light }),
  }
}
