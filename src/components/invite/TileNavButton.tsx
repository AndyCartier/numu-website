import Link from 'next/link'

/** The distinct button in every top bar. Not shown on the tile page itself or in the investor view. */
export default function TileNavButton({ dark = false }: { dark?: boolean }) {
  return <Link href="/design-your-tile" className={`tile-nav${dark ? ' is-dark' : ''}`} data-tile-entry="menu">Design <span>your tile</span></Link>
}
