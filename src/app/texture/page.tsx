import type { Metadata } from 'next'
import { SubpageNav } from '@/components/SubpageNav'
import TileBand from '@/components/invite/TileBand'
import TextureKit from '@/components/TextureKit'

const title = 'Free PALMYCO texture for architects | NUMU'
const description = 'A seamless 2K mycelium surface texture with height and normal maps, made from a photograph of NUMU’s grown material in Dubai.'
const image = '/images/texture-kit/palmyco-swatch.jpg'

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/texture' },
  openGraph: { title, description, url: '/texture', siteName: 'NUMU', images: [{ url: image, width: 1024, height: 1024, alt: 'Seamless PALMYCO surface texture' }] },
  twitter: { card: 'summary_large_image', title, description, images: [image] },
}

export default function TexturePage() {
  return (
    <main style={{ minHeight: '100vh', backgroundColor: '#f5f1e8', color: '#1a1714' }}>
      <SubpageNav currentPath="/texture" />
      <TextureKit source="texture-page" heading="h1" />
      <TileBand page="texture" last />
    </main>
  )
}
