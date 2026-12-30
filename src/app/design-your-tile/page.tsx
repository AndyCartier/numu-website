import type { Metadata } from 'next'
import { Suspense } from 'react'
import { SubpageNav } from '@/components/SubpageNav'
import TileDesignerLoader from '@/components/tile-designer/TileDesignerLoader'
import { COPY, fill, specimenWords } from '@/lib/tile-designer/copy'
import { decodeDesign, encodeDesign, studyCode } from '@/lib/tile-designer/share'
import { defaultDesignShape } from '@/lib/tile-designer/families'
import { defaultWall } from '@/lib/tile-designer/arrangement'
import TileIntro from '@/components/tile-designer/intro/TileIntro'
import { opensDesigner } from '@/components/tile-designer/intro/entry'
import { SAVED_KEY } from '@/lib/tile-designer/saved'
import { ownDesignScript } from '@/components/tile-designer/load/ownDesign'
import './tile-designer.css'
import Link from 'next/link'

// The share image: the default design's specimen card in landscape (specimen.ts), a visualisation study.
const SHARE_IMAGE = { url: '/tile-designer/design-your-tile-share.jpg', width: 1200, height: 630, alt: COPY.meta.ogAlt }
/** Raise when the drawing in og/route.tsx changes: preview images are cached for a year under their URL. */
const OG_VERSION = 3

/** The design a new visitor starts on (defaultDesign in TileDesigner.tsx): the one in the still picture. */
const DEFAULT_CODE = encodeDesign({ v: 3, shape: defaultDesignShape(), size: { outline: 'square', widthMm: 300, heightMm: 300 }, wall: defaultWall() })
const SHELL_WORDS = { eyebrow: COPY.eyebrow, loading: COPY.loading, views: COPY.views, steps: COPY.steps, unavailable: COPY.unavailable }

const BASE: Metadata = {
  title: COPY.meta.title,
  description: COPY.meta.description,
  alternates: { canonical: '/design-your-tile' },
  openGraph: {
    title: COPY.meta.title,
    description: COPY.meta.description,
    url: '/design-your-tile',
    type: 'website',
    siteName: 'NUMU',
    images: [SHARE_IMAGE],
  },
  twitter: { card: 'summary_large_image', title: COPY.meta.title, description: COPY.meta.description, images: [SHARE_IMAGE] },
}

/**
 * A shared design link (?d=) unfurls with a picture of that design (og/route.tsx) and its name. Without a code,
 * or with one that does not decode, the page keeps its own title and default image. The canonical stays the page.
 */
export async function generateMetadata({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const raw = (await searchParams).d
  const design = typeof raw === 'string' ? decodeDesign(raw) : null
  if (!design) return BASE
  const code = encodeDesign(design)
  const w = specimenWords(design)
  const title = fill(COPY.meta.designTitle, { name: w.name })
  const description = fill(COPY.meta.designDescription, { name: w.name, values: w.values })
  const image = { url: `/design-your-tile/og?d=${code}&v=${OG_VERSION}`, width: 1200, height: 630, alt: fill(COPY.meta.designAlt, { name: w.name, values: w.values, code: studyCode(design) }) }
  return {
    ...BASE,
    openGraph: { ...BASE.openGraph, title, description, url: `/design-your-tile?d=${code}`, images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  }
}

export default async function DesignYourTilePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const direct = opensDesigner(await searchParams, null, null)
  return (
    <main className="td-page" tabIndex={-1} aria-label={COPY.title}>
      <SubpageNav currentPath="/design-your-tile" tone="dark" />
      <header className="td-header">
        <p className="td-eyebrow">{COPY.eyebrow}</p>
        <h1 className="td-title">{COPY.title}</h1>
        <p className="td-intro">{COPY.intro}</p>
      </header>
      <noscript>
        <style>{'.td-shell[aria-busy="true"]{display:none}'}</style>
        <section className="td-shell td-unavailable" aria-label={COPY.eyebrow}>
          <p>{COPY.unavailable.text}</p>
          <Link className="td-primary" href="/#contact">{COPY.unavailable.link}</Link>
        </section>
      </noscript>
      <script suppressHydrationWarning dangerouslySetInnerHTML={{ __html: ownDesignScript(DEFAULT_CODE, direct) }} />
      <Suspense fallback={<div className="td-shell-fallback">{COPY.loading}</div>}>
        {direct
          ? <TileDesignerLoader words={SHELL_WORDS} />
          : <TileIntro title={COPY.title} teaser={COPY.teaser} words={SHELL_WORDS} savedKey={SAVED_KEY}
              nav={<SubpageNav currentPath="/design-your-tile" />} />}
      </Suspense>
    </main>
  )
}
