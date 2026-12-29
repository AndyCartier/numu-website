import TileBand from '@/components/invite/TileBand'
import TextureKit from '@/components/TextureKit'
import { SeoLandingPage } from '@/components/seo/SeoLandingPage'
import { buildSeoMetadata } from '@/lib/seo'
import { requireSeoPage } from '@/lib/seoPages'

const page = requireSeoPage('acoustic-panels-dubai')

export const metadata = buildSeoMetadata(page)

export default function AcousticPanelsDubaiPage() {
  return <SeoLandingPage page={page}><TextureKit source="acoustic-panels-dubai" /><TileBand page="acoustic" last /></SeoLandingPage>
}
