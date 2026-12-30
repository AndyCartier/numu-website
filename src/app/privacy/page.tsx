import { SubpageNav } from '@/components/SubpageNav'
import Link from 'next/link'
import type { Metadata } from 'next'
import { AnalyticsSwitch } from '@/components/Analytics'

export const metadata: Metadata = {
  title: 'Privacy Policy — NUMU',
  description: 'How NUMU collects, uses, stores, and protects website inquiry data.',
}

export default function PrivacyPage() {
  return (
    <main style={{ minHeight: '100vh', backgroundColor: '#f5f1e8', color: '#1a1714' }}>
      <SubpageNav currentPath="/privacy" />
      <div className="numu-reading">
        <Link href="/" className="numu-back">
          NUMU / Back Home
        </Link>

        <p className="numu-label">Privacy Policy</p>
        <h1 className="font-display numu-title mt-4 mb-6">
          Privacy for inquiry and investor requests.
        </h1>
        <p className="numu-copy mb-12">
          Effective May 24, 2026. Updated 29 December 2026. This site is operated by NUMU in Dubai, UAE. If you contact us through this website, we collect only the information needed to respond to your request and manage the relationship that follows.
        </p>

        <section>
          <p className="numu-label">What We Collect</p>
          <p className="numu-copy">
            We collect the email address you submit through our website contact forms, along with the request type you chose and the page or source that triggered the inquiry. We also collect limited technical information needed to protect the form, such as request headers, approximate network origin, and anti-spam signals. If you take the packaging test on numu.bio/grow, we also store your answers, your score and the product name you choose to enter.
          </p>
        </section>

        <section>
          <p className="numu-label">Design your tile</p>
          <p className="numu-copy">
            We try to save your design at numu.bio/design-your-tile in your own browser. If you have not changed it for 90 days, it is removed the next time you open the page. Start again removes it straight away. We receive a design only when you send it to us, together with what you enter in the form.
          </p>
          <p className="numu-copy">
            A brief can include your contact, project, wall and design details. We record which design terms you accepted and whether we may show your design publicly with your name.
            The email to NUMU includes tile and room images. A photo of your own wall stays on your device. It reaches us only if you tick the box to attach it to your brief.
            If you receive a confirmation, it includes design details and a link to reopen your design. It may include a drawing of your tile, but no room image or wall photo.
          </p>
          <p className="numu-copy">
            With “Email me my design”, we use your email address to send you a design pack. Your name and role are optional. Our team may also receive an email with your contact details, role and design summary.
            For both forms, we may store your request and design links even if the email fails.
          </p>
        </section>

        <section>
          <p className="numu-label">How We Use It</p>
          <p className="numu-copy">
            We use submitted information to reply to project inquiries, sample requests, and investor deck requests, to prevent spam or abusive traffic, and to maintain basic operational records for business follow-up. We also use your email to send the pilot guide and the two short follow-up emails you signed up for, and an automatic confirmation when you send a project or sample request. If you download the texture kit, we email you the link and may send one personal note.
          </p>
        </section>

        <section>
          <p className="numu-label">How It Is Processed</p>
          <p className="numu-copy">
            Website requests are processed through our website infrastructure and email service providers. At the time of writing, this site is hosted on Vercel, emails are delivered through Resend, and website requests and test results are stored in a database hosted by Supabase in the EU (Frankfurt region). We do not sell personal information or use submitted inquiry emails for unrelated advertising lists without further permission.
          </p>
        </section>

        <section id="analytics" style={{ borderTop: '1px solid rgba(26,23,20,0.12)', paddingTop: '2rem', marginTop: '2rem' }}>
          <p className="numu-label">Analytics</p>
          <p className="numu-copy">
            We use Google Analytics to see which pages are read and which forms are sent. In the tile designer, we count which steps you pause on, whether you start a photo, mark a wall or add an object, and which forms you start and send, without sharing your photo or form entries with Google. It sets cookies and shares technical data with Google, such as your browser, approximate location and the pages you visit. We do not send Google your email address, name or message, and advertising features are off. Visitors in Europe are asked first. Everyone can switch it off here.
          </p>
          <AnalyticsSwitch />
        </section>

        <section>
          <p className="numu-label">Retention</p>
          <p className="numu-copy">
            We keep inquiry records only for as long as reasonably necessary to manage conversations, evaluate business opportunities, keep internal correspondence, and meet legal or accounting obligations.
          </p>
        </section>

        <section>
          <p className="numu-label">Your Choices</p>
          <p className="numu-copy">
            You may ask us to update or delete inquiry information you previously submitted, subject to any legal obligations that require retention. You can also choose not to use the website forms and contact us through other public NUMU channels instead. You can stop the follow-up emails at any time by replying STOP, or by writing to andy@numu.bio.
          </p>
        </section>

        <section>
          <p className="numu-label">Contact</p>
          <p className="numu-copy">
            For privacy requests or questions about this policy, contact NUMU at <a href="mailto:andy@numu.bio" style={{ color: 'inherit' }}>andy@numu.bio</a>.
          </p>
        </section>
      </div>
    </main>
  )
}
