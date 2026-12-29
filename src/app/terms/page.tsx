import { SubpageNav } from '@/components/SubpageNav'
import Link from 'next/link'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Terms of Use — NUMU',
  description: 'Terms governing use of the NUMU website and contact surfaces.',
}

export default function TermsPage() {
  return (
    <main style={{ minHeight: '100vh', backgroundColor: '#f5f1e8', color: '#1a1714' }}>
      <SubpageNav currentPath="/terms" />
      <div className="numu-reading">
        <Link href="/" className="numu-back">
          NUMU / Back Home
        </Link>

        <p className="numu-label">Terms of Use</p>
        <h1 className="font-display numu-title mt-4 mb-6">
          Terms for using the NUMU website.
        </h1>
        <p className="numu-copy mb-12">
          Effective May 24, 2026. By using this website, you agree to these terms. If you do not agree, please do not use the site or its contact forms.
        </p>

        <section>
          <p className="numu-label">Website Content</p>
          <p className="numu-copy">
            This site is provided for general informational, commercial, and relationship-building purposes. We may update, remove, or revise site content at any time without notice.
          </p>
        </section>

        <section>
          <p className="numu-label">No Offer or Commitment</p>
          <p className="numu-copy">
            Public website content does not constitute a binding commercial offer, technical guarantee, financing commitment, or securities offering. Investor materials, where access is granted, are confidential and are shared for discussion purposes only.
          </p>
        </section>

        <section>
          <p className="numu-label">Acceptable Use</p>
          <p className="numu-copy">
            You agree not to misuse the website, attempt unauthorized access, interfere with the site or its forms, scrape protected materials, submit spam, or use the site in any way that could damage NUMU or other users.
          </p>
        </section>

        <section>
          <p className="numu-label">Intellectual Property</p>
          <p className="numu-copy">
            Unless otherwise stated, the site design, text, visuals, trademarks, product names, and associated materials belong to NUMU or are used with permission. You may not reuse them beyond normal viewing and evaluation without written consent.
          </p>
        </section>

        <section>
          <p className="numu-label">External Services</p>
          <p className="numu-copy">
            This site may rely on third-party infrastructure and service providers to operate. We are not responsible for outages, delays, or failures caused by those providers beyond our reasonable control.
          </p>
        </section>

        <section>
          <p className="numu-label">Contact</p>
          <p className="numu-copy">
            Questions about these terms can be sent to <a href="mailto:andy@numu.bio" style={{ color: 'inherit' }}>andy@numu.bio</a>.
          </p>
        </section>
      </div>
    </main>
  )
}
