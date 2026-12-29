import Link from 'next/link'

// The tile designer's way in on other pages: a wide picture made with the tool, one line and one button.
// Each page has its own pattern, finish and room. FOLD is NUMU's finished panel; this is the visitor's own pattern.
const BANDS = {
  fold: { title: 'Want a pattern of your own?', line: 'FOLD is our finished panel. Here you shape a tile yourself and see it on a wall.', alt: 'A pale wall of tiles with an organic cell pattern, in low sunlight', w: 1920, h: 756 },
  palmyco: { title: 'The same material, your pattern.', line: 'Shape a tile, choose a finish and see it in a room.', alt: 'A living room at dusk with a wall of brown stepped tiles', w: 1920, h: 778 },
  texture: { title: 'From texture to tile.', line: 'Choose the relief and the finish yourself, then see them on a wall.', alt: 'Close view of an orange tile finish with pale growth on top', w: 1440, h: 775 },
  acoustic: { title: 'A wall with your own pattern.', line: 'Shape a tile and see it at full scale. A design study, not an acoustic rating.', alt: 'A meeting room with a wall of orange tiles with quarter-circle relief', w: 1920, h: 778 },
  shop: { title: 'Made to your own pattern.', line: 'Shape a tile, see it on your own wall and send it to us.', alt: 'A bedroom with a wall of pale tiles with an arched relief', w: 1920, h: 778 },
} as const

export default function TileBand({ page, last = false }: { page: keyof typeof BANDS; last?: boolean }) {
  const b = BANDS[page]
  return (
    <aside className={`tile-band${last ? ' is-last' : ''}`} aria-label="Design your tile">
      <picture>
        <source media="(max-width: 700px)" srcSet={`/tile-designer/invite/${page}-phone.webp`} />
        { }
        <img src={`/tile-designer/invite/${page}.webp`} alt={b.alt} width={b.w} height={b.h} loading="lazy" decoding="async" />
      </picture>
      <div className="tile-band-copy">
        <div>
          <p className="tile-band-title font-display">{b.title}</p>
          <p className="tile-band-line">{b.line} <span>Picture: visualisation made with the tool.</span></p>
        </div>
        <Link href="/design-your-tile" className="tile-cta" data-tile-entry={`product-${page}`}>Design your tile <span aria-hidden="true">→</span></Link>
      </div>
    </aside>
  )
}
