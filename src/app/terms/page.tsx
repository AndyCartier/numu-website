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

        <section id="tile-designs" style={{ scrollMarginTop: '6rem' }}>
          <p className="numu-label">Tile Designs</p>
          <div className="numu-copy" style={{ display: 'grid', gap: '1em' }}>
            <p>Version of 30 December 2026. These terms apply when you send a design to NUMU from Design your tile.</p>
            <p><strong>What belongs to NUMU.</strong> The tool, its patterns and shapes, the files it makes, and any mould, tooling and manufacturing method. A tile made only with NUMU’s patterns and settings is a NUMU design. If you hold any economic right in that tile design, you transfer it to NUMU, worldwide and for the full term of protection, so NUMU can copy, adapt, make, sell, show and register it as part of its products and services.</p>
            <p><strong>What stays yours.</strong> Anything you draw or add yourself. For that part, you give NUMU a non-exclusive, free licence, worldwide and for the full term of protection, to copy, adapt, make and sell tiles based on it, and to use it to review your request, make samples and develop its products. This does not cover your logo, brand name or photos, which NUMU only uses to answer your request.</p>
            <p><strong>Your confirmation.</strong> What you draw or add is your own work, or you have permission to use it, and it copies no one else’s design, artwork or logo.</p>
            <p><strong>Showing your design.</strong> NUMU shows a design you sent, with your name, only if you ticked the separate box. You can change your mind at any time by writing to the address below, and we will stop using it in new posts and remove it from our own pages.</p>
            <p><strong>Similar designs.</strong> Other visitors can reach a similar tile with the same tool. Sending a design does not reserve it for you. If you order a sample or a project, a separate signed agreement can say otherwise.</p>
          </div>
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
