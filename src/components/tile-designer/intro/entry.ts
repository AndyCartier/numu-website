export const STARTED_KEY = 'numu.tile.started'

type Address = { d?: string | string[]; utm_medium?: string | string[] }

export function opensDesigner({ d, utm_medium }: Address, saved: string | null, started: string | null) {
  if (d !== undefined || started === '1') return true
  if (Array.isArray(utm_medium) ? utm_medium.includes('short_link') : utm_medium === 'short_link') return true
  if (!saved) return false
  try {
    const design = JSON.parse(saved)
    return typeof design?.d === 'string' && design.d.length > 0
  } catch { return false }
}
