import type { Metadata } from 'next'
import Link from 'next/link'
import { SubpageNav } from '@/components/SubpageNav'
import { FAQ_ITEMS } from '@/lib/siteFacts'

export const metadata: Metadata = {
  title: 'NUMU FAQ | PALMYCO and FOLD acoustic panels',
  description: 'Answers to common questions about PALMYCO, FOLD acoustic panels, testing, lead times, humidity, and pricing.',
  alternates: { canonical: '/faq' },
}

const faqJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: FAQ_ITEMS.map(({ question, answer }) => ({
    '@type': 'Question',
    name: question,
    acceptedAnswer: { '@type': 'Answer', text: answer },
  })),
}

export default function FaqPage() {
  return (
    <main style={{ minHeight: '100vh', backgroundColor: '#f5f1e8', color: '#1a1714' }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }} />
      <SubpageNav currentPath="/faq" />
      <div className="numu-reading">
        <p className="numu-muted numu-small font-sans uppercase tracking-[0.18em]">Frequently asked questions</p>
        <h1 className="numu-title font-display mt-5 mb-14">PALMYCO and FOLD, explained.</h1>
        <div style={{ borderTop: '1px solid rgba(26,23,20,0.16)' }}>
          {FAQ_ITEMS.map(({ question, answer }) => (
            <section key={question} className="py-9 md:py-11" style={{ borderBottom: '1px solid rgba(26,23,20,0.12)' }}>
              <h2 className="numu-heading font-display mb-5">{question}</h2>
              <p className="numu-muted numu-body font-sans" style={{ lineHeight: 1.85, maxWidth: 760 }}>{answer}</p>
            </section>
          ))}
        </div>
        <nav aria-label="Related NUMU pages" className="flex flex-wrap gap-x-6 gap-y-3 pt-8 font-sans">
          <Link className="underline underline-offset-4" href="/palmyco">PALMYCO material system</Link>
          <Link className="underline underline-offset-4" href="/fold">FOLD acoustic panels</Link>
          <Link className="underline underline-offset-4" href="/case-studies">Projects and installations</Link>
          <Link className="underline underline-offset-4" href="/shop">Objects &amp; Surfaces</Link>
        </nav>
      </div>
    </main>
  )
}
