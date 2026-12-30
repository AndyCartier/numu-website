const steps = ['shape', 'relief', 'border', 'size', 'finish', 'room', 'photo', 'send'] as const
const intro = ['shown', 'started'] as const
const wall = ['photo_started', 'wall_marked', 'object_added'] as const
const draw = ['opened', 'done'] as const
const forms = ['brief', 'email'] as const
const actions = ['opened', 'sent'] as const

type TileEvent =
  | ['tile_intro', typeof intro[number]]
  | ['tile_step', typeof steps[number]]
  | ['tile_wall', typeof wall[number]]
  | ['tile_draw', typeof draw[number]]
  | ['tile_form', typeof forms[number], typeof actions[number]]

type Gate = Pick<typeof import('../analytics'), 'isMeasuredHost' | 'readAnalyticsState'>

// One instance per mounted designer, shared across all form placements.
export function createTileTracker(gate: Gate) {
  const seen = new Set<string>()
  return (...args: TileEvent) => {
    try {
      const [event, value, action] = args
      let fields: Record<string, string>
      if (event === 'tile_step' && args.length === 2 && steps.includes(value)) fields = { step: value }
      else if (event === 'tile_intro' && args.length === 2 && intro.includes(value)) fields = { action: value }
      else if (event === 'tile_wall' && args.length === 2 && wall.includes(value)) fields = { action: value }
      else if (event === 'tile_draw' && args.length === 2 && draw.includes(value)) fields = { action: value }
      else if (event === 'tile_form' && args.length === 3 && forms.includes(value) && actions.includes(action)) fields = { form: value, action }
      else return

      const key = args.join('/')
      if (seen.has(key) || !gate.isMeasuredHost(window.location.hostname) || gate.readAnalyticsState() !== 'on' || !window.gtag) return
      seen.add(key)
      window.gtag('event', event, fields)
    } catch { /* Analytics is optional. */ }
  }
}
