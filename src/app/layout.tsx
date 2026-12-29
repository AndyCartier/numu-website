import type { Metadata, Viewport } from 'next'
import { buildAbsoluteUrl, SITE_URL } from '@/lib/site'
import { NUMU_NAP, NUMU_SUMMARY } from '@/lib/siteFacts'
import BreadcrumbJsonLd from '@/components/BreadcrumbJsonLd'
import GlobalImageLightbox from '@/components/GlobalImageLightbox'
import '@/components/invite/invite.css'
import SiteFooter from '@/components/SiteFooter'
import ScrollReveal from '@/components/ScrollReveal'
import { Fraunces, Inter } from 'next/font/google'
import { DESIGN } from '@/lib/design'
import Analytics from '@/components/Analytics'
import Eggs from '@/components/eggs/Eggs'
import './globals.css'

// Self-hosted at build time (no request to Google from the visitor's browser).
// Fraunces is the display serif named in NUMU_DESIGN.md; Inter is its text grotesk.
const display = Fraunces({ subsets: ['latin'], axes: ['opsz', 'SOFT'], variable: '--font-fraunces', display: 'swap' })
const text = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' })


// Browser chrome and home-screen colour match the site's cream background.
export const viewport: Viewport = { themeColor: '#f5f1e8', width: 'device-width', initialScale: 1 }

export const metadata: Metadata = {
  metadataBase: buildAbsoluteUrl('/'),
  title: 'NUMU | Mycelium Materials, Mushroomiya Lamp, and Bio-Composite Systems in Dubai',
  description:
    'NUMU builds mycelium acoustic panels, the Mushroomiya lamp, and bio-composite material systems in Dubai, creating a local UAE and GCC alternative to imported synthetic foams and boards.',
  keywords: [
    'NUMU',
    'mycelium acoustic panels Dubai',
    'Mushroomiya lamp',
    'mycelium lamp Dubai',
    'bio composite materials UAE',
    'mycelium materials GCC',
    'bio based materials Dubai',
    'acoustic panels UAE',
    'ISRU mycelium composites',
  ],
  alternates: {
    canonical: '/',
  },
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: 'NUMU | Mycelium Materials, Mushroomiya Lamp, and Bio-Composite Systems in Dubai',
    description:
      'A Dubai-based mycelium materials company building acoustic, product, thermal, packaging, and partnership pathways for the UAE and GCC.',
    siteName: 'NUMU',
    url: '/',
    type: 'website',
    images: [
      {
        url: '/images/projects/acoustic_render_07.jpg',
        width: 1600,
        height: 900,
        alt: 'FOLD grown acoustic panel surface (visualisation)',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'NUMU | Mycelium Materials, Mushroomiya Lamp, and Bio-Composite Systems in Dubai',
    description:
      'A Dubai-based mycelium materials company building local acoustic, product, and bio-composite alternatives for the GCC.',
    images: ['/images/projects/acoustic_render_07.jpg'],
  },
}

const websiteJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  publisher: { '@id': `${SITE_URL}/#organization` },
  name: 'NUMU',
  url: SITE_URL,
  description:
    'NUMU builds mycelium acoustic panels, the Mushroomiya lamp, and bio-composite materials in Dubai for the UAE and GCC.',
}

const organizationJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  '@id': `${SITE_URL}/#organization`,
  name: NUMU_NAP.brandName,
  legalName: NUMU_NAP.legalName,
  url: SITE_URL,
  email: NUMU_NAP.email,
  logo: buildAbsoluteUrl('/branding/logo-black-numu.png').toString(),
  description: NUMU_SUMMARY,
  address: {
    '@type': 'PostalAddress',
    streetAddress: NUMU_NAP.address.split(', Dubai, United Arab Emirates')[0],
    addressLocality: 'Dubai',
    addressCountry: 'AE',
  },
  sameAs: [
    'https://www.instagram.com/numu.bio',
    'https://www.linkedin.com/company/numu-bio',
  ],
  areaServed: ['Dubai', 'UAE', 'GCC'],
}

const andyCartierJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Person',
  name: 'Andy Cartier',
  jobTitle: 'Founder & CEO',
  worksFor: { '@id': organizationJsonLd['@id'] },
}


export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className={`${display.variable} ${text.variable}`}>
      <body>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd) }}
        />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(andyCartierJsonLd) }} />
        {children}
        <SiteFooter />
        <GlobalImageLightbox />
        <ScrollReveal />
        <BreadcrumbJsonLd />
        <Analytics />
        {DESIGN.eggs && <Eggs />}
      </body>
    </html>
  )
}
