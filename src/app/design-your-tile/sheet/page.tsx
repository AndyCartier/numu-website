import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { COPY, fill } from '@/lib/tile-designer/copy'
import { LEAD_FLAGS } from '@/lib/tile-designer/leadFlags'
import { readView, ROOM_PARAM } from '@/lib/tile-designer/linkView'
import { decodeDesign, designLink, studyCode } from '@/lib/tile-designer/share'
import { buildAbsoluteUrl } from '@/lib/site'
import SheetImages from '@/components/tile-designer/sheet/SheetImages'
import './sheet.css'

const S = COPY.sheet
type Search = Promise<Record<string, string | string[] | undefined>>
const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined)

export async function generateMetadata({ searchParams }: { searchParams: Search }): Promise<Metadata> {
  const d = one((await searchParams).d)
  const design = d ? decodeDesign(d) : null
  return {
    title: design ? fill(S.metaTitle, { code: studyCode(design) }) : S.metaTitleNone,
    robots: { index: false, follow: false },
  }
}

export default async function DesignSheetPage({ searchParams }: { searchParams: Search }) {
  if (!LEAD_FLAGS.designSheet) notFound()
  const q = await searchParams
  const encoded = one(q.d) ?? ''
  const design = encoded ? decodeDesign(encoded) : null
  const room = one(q.r), light = one(q.l)

  if (!design) {
    return (
      <main className="tds-page">
        <div className="tds-invalid">
          <p>{S.invalid}</p>
          <Link className="tds-btn tds-btn-primary" href="/design-your-tile">{S.open}</Link>
        </div>
      </main>
    )
  }

  const link = designLink(design, buildAbsoluteUrl('/').origin, readView({ get: k => one(q[k]) ?? null }))
  return (
    <main className="tds-page" data-lightbox="off" aria-label={S.title}>
      <SheetImages key={JSON.stringify([encoded, room, light])} design={design} encoded={encoded} link={link}
        room={room && ROOM_PARAM.test(room) ? room : undefined}
        light={light && ROOM_PARAM.test(light) ? light : undefined} />
    </main>
  )
}
