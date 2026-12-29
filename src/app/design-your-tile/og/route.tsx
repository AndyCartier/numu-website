import { ImageResponse } from 'next/og'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { COPY, specimenWords } from '@/lib/tile-designer/copy'
import { decodeDesign, studyCode } from '@/lib/tile-designer/share'
import { representativeFinish } from '@/lib/tile-designer/arrangement'
import { NUMU_MARK_INK } from '@/lib/tile-designer/numuMark'
import { encodePng, renderRelief, RELIEF_TONE } from '@/lib/tile-designer/reliefPng'
import type { FinishId, TileDesign } from '@/lib/tile-designer/types'

/**
 * The link preview for a shared design: GET /design-your-tile/og?d=<share code>&v=<n>.
 * The specimen card in landscape (as specimen.ts draws it in the browser), drawn on the server without WebGL:
 * a shaded drawing of the tile from its heightfield, its name, values, tone swatches, VISUALISATION STUDY with
 * the study code, and the site. A missing or invalid code is sent to the page's default image.
 * The image depends only on the code and on this file, so it is cached for a year; raise OG_VERSION in page.tsx
 * when the drawing changes.
 */
export const runtime = 'nodejs'

const W = 1200, H = 630
const PAPER = '#eeeae3', WELL = '#e4ded3', INK = '#1a1714', MUTED = '#4a4642', FAINT = '#6b645c'
const FONT_DIR = join(process.cwd(), 'src/app/design-your-tile/og/fonts')
// Static cuts of Fraunces (opsz 72, wght 400) and Inter (500, 600), Latin only, under the SIL Open Font License.
const fonts = Promise.all([
  readFile(join(FONT_DIR, 'Fraunces-72pt-Regular-subset.ttf')),
  readFile(join(FONT_DIR, 'Inter-Medium-subset.ttf')),
  readFile(join(FONT_DIR, 'Inter-SemiBold-subset.ttf')),
])

const hex = (c: [number, number, number]) => `#${c.map(v => v.toString(16).padStart(2, '0')).join('')}`

/** The tones the wall uses, in the order the values line names them. */
function tones(d: TileDesign): FinishId[] {
  const used = new Set<FinishId>()
  const w = d.wall
  if (w.arrangement === 'checker') w.checker.forEach(f => used.add(f))
  else if (w.arrangement === 'scatter') (Object.keys(w.mix) as FinishId[]).forEach(f => { if (w.mix[f] > 0) used.add(f) })
  else if (w.arrangement === 'drift') (['ivory', 'rust', 'dark'] as FinishId[]).forEach(f => used.add(f))
  else used.add(w.finish)
  Object.values(w.overrides).forEach(f => used.add(f))
  if (!used.size) used.add(representativeFinish(w))
  return (['ivory', 'rust', 'dark'] as FinishId[]).filter(f => used.has(f))
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const code = url.searchParams.get('d')
  const design = code ? decodeDesign(code) : null
  if (!design) return Response.redirect(new URL('/tile-designer/design-your-tile-share.jpg', url), 302)

  let parts: { fonts: Buffer[]; words: { name: string; values: string }; study: string; png: string; w: number; h: number; nameSize: number }
  try {
    const fontData = await fonts
    const words = specimenWords(design)
    const finish = representativeFinish(design.wall)
    // The tile fills 500 px of the 630 px plate on its long side, as on the card.
    const relief = renderRelief(design.shape, design.size, finish, { px: 500, pad: 65, ground: [0xe4, 0xde, 0xd3] })
    const png = Buffer.from(encodePng(relief.width, relief.height, relief.rgb)).toString('base64')
    // The name in the display face, shrunk until it fits the 438 px column (about half an em a letter).
    const nameSize = Math.max(48, Math.min(84, Math.floor(438 / (words.name.length * 0.5))))
    parts = { fonts: fontData, words, study: studyCode(design), png, w: relief.width, h: relief.height, nameSize }
  } catch {
    return Response.redirect(new URL('/tile-designer/design-your-tile-share.jpg', url), 302)
  }
  const { words, study, png, nameSize } = parts
  const [fraunces, interMedium, interSemi] = parts.fonts
  const relief = { width: parts.w, height: parts.h }

  return new ImageResponse(
    (
      <div style={{ width: W, height: H, display: 'flex', background: PAPER, position: 'relative' }}>
        <div style={{ position: 'absolute', left: 0, top: 0, width: 630, height: 630, background: WELL, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
          <img src={`data:image/png;base64,${png}`} width={relief.width} height={relief.height} style={{ width: relief.width, height: relief.height }} />
        </div>
        <div style={{ position: 'absolute', left: 690, top: 92, width: 438, display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontFamily: 'Fraunces', fontSize: nameSize, lineHeight: 1.05, color: INK, letterSpacing: '-0.01em' }}>{words.name}</div>
          <div style={{ fontFamily: 'Inter', fontWeight: 500, fontSize: 28, lineHeight: 1.3, color: MUTED, marginTop: 18 }}>{words.values}</div>
          <div style={{ display: 'flex', gap: 22, marginTop: 30 }}>
            {tones(design).map(f => (
              <div key={f} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 26, height: 26, background: hex(RELIEF_TONE[f]), borderRadius: 3, border: '1px solid rgba(26, 23, 20, 0.14)' }} />
                <div style={{ fontFamily: 'Inter', fontWeight: 500, fontSize: 20, color: MUTED }}>{COPY.finish.names[f]}</div>
              </div>
            ))}
          </div>
        </div>
        <div style={{ position: 'absolute', left: 690, top: 518, display: 'flex', fontFamily: 'Inter', fontWeight: 600, fontSize: 18, letterSpacing: 2.5 }}>
          <span style={{ color: FAINT }}>{COPY.tag}&nbsp;</span>
          <span style={{ color: INK }}>{study}</span>
        </div>
        <div style={{ position: 'absolute', left: 690, top: 552, display: 'flex', fontFamily: 'Inter', fontWeight: 500, fontSize: 20, color: FAINT }}>{COPY.share.site}</div>
        {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
        <img src={NUMU_MARK_INK} width={88} height={97} style={{ position: 'absolute', left: 1040, top: 479, width: 88, height: 97, opacity: 0.55 }} />
      </div>
    ),
    {
      width: W,
      height: H,
      fonts: [
        { name: 'Fraunces', data: fraunces, weight: 400, style: 'normal' },
        { name: 'Inter', data: interMedium, weight: 500, style: 'normal' },
        { name: 'Inter', data: interSemi, weight: 600, style: 'normal' },
      ],
      headers: { 'Cache-Control': 'public, max-age=31536000, immutable' },
    },
  )
}

