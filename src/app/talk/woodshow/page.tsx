import type { Metadata } from 'next'
import WoodshowDeckClient from './WoodshowDeckClient'
import './woodshow.css'
import { WOODSHOW_SLIDE_COUNT } from '@/lib/woodshowDeck'

export const metadata: Metadata = {
  title: 'NUMU WoodShow Talk',
  description: 'Hidden local route for the NUMU Dubai WoodShow 2026 talk deck.',
  robots: 'noindex, nofollow',
}

type PageProps = {
  searchParams?: Promise<{
    slide?: string | string[]
    singleSlide?: string | string[]
    snapshot?: string | string[]
  }>
}

export default async function WoodshowTalkPage({ searchParams }: PageProps) {
  const query = await searchParams
  const rawSlide =
    (Array.isArray(query?.slide) ? query?.slide[0] : query?.slide) ??
    (Array.isArray(query?.singleSlide) ? query?.singleSlide[0] : query?.singleSlide)
  const rawSnapshot = Array.isArray(query?.snapshot) ? query?.snapshot[0] : query?.snapshot
  const slideNumber = Number(rawSlide)
  const singleSlide = Number.isFinite(slideNumber) && slideNumber >= 1 && slideNumber <= WOODSHOW_SLIDE_COUNT ? slideNumber : undefined
  const snapshot = rawSnapshot === '1'

  return (
    <main>
      <WoodshowDeckClient singleSlide={singleSlide} snapshot={snapshot} />
    </main>
  )
}
