import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { timingSafeEqual } from 'node:crypto'
import StudioLoader from '@/components/tile-designer/studio/StudioLoader'
import '../tile-designer.css'

/**
 * NUMU's tile studio: renders of curated designs for NUMU's own posts. Open in development. In production it is
 * a 404 unless TILE_STUDIO_KEY is set on the server and the page is opened with ?key=<that value>.
 */
export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Tile studio | NUMU', robots: { index: false, follow: false } }

function allowed(given: string | string[] | undefined) {
  if (process.env.NODE_ENV !== 'production') return true
  const secret = process.env.TILE_STUDIO_KEY
  if (!secret || typeof given !== 'string') return false
  const a = Buffer.from(given), b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

export default async function TileStudioPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!allowed((await searchParams).key)) notFound()
  return (
    <main className="td-page">
      <StudioLoader />
    </main>
  )
}
