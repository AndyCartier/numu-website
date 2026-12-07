import { CHAPTERS } from './chapters'

// The main navigation is the chapter list, in reading order (src/lib/chapters.ts).
export const PRIMARY_NAV_LINKS = CHAPTERS.map(c => ({ href: c.href, label: ({ material: 'Materials', fold: 'FOLD panels', mushroomiya: 'Lighting', objects: 'Products' } as Record<string, string>)[c.id] || c.nav, id: c.id }))
