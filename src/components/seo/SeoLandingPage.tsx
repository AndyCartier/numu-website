import Image from '@/components/SafariSafeImage'
import Link from 'next/link'
import { SubpageNav } from '@/components/SubpageNav'
import { buildSeoJsonLd, type SeoPageData } from '@/lib/seo'

export function SeoLandingPage({ page, children }: { page: SeoPageData; children?: React.ReactNode }) {
  const jsonLd = buildSeoJsonLd(page)

  return (
    <main className="numu-guide">
      <SubpageNav currentPath={page.path} />
      <div className="numu-guide-inner">

        <section
          style={{
            display: 'grid',
            gap: '2.5rem',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))',
            alignItems: 'center',
          }}
        >
          <div>
            <p className="numu-label">{page.kicker}</p>
            <h1 className="numu-title font-display mt-4 mb-5">
              {page.heading}
            </h1>
            <p className="numu-copy mb-8">
              {page.intro}
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
              <Link href="/#contact" className="numu-button">
                Contact NUMU
              </Link>
              <Link href="/shop" className="numu-button numu-secondary">
                View objects &amp; surfaces
              </Link>
            </div>
          </div>

          <div className="numu-guide-media">
            <Image
              src={page.image.src}
              alt={page.image.alt}
              fill
              sizes="(max-width: 960px) 100vw, 50vw"
              style={{ objectFit: 'cover', objectPosition: 'center' }}
            />
            <div className="numu-guide-caption">
              <p className="numu-small mb-2">
                Material / application guide
              </p>
              <p
                className="font-display"
                style={{ fontSize: '1.4rem', lineHeight: 1.15, letterSpacing: '-0.02em' }}
              >
                Materials, applications and next steps for your project.
              </p>
            </div>
          </div>
        </section>

        <section
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 1,
            backgroundColor: 'rgba(26,23,20,0.12)',
            margin: '4rem 0',
          }}
        >
          {page.highlights.map((item) => (
            <div key={item.label} style={{ backgroundColor: 'rgba(255,255,255,0.42)', padding: '1.15rem 1rem' }}>
              <p className="numu-label mb-2">{item.label}</p>
              <p className="font-display" style={{ fontSize: '1.35rem', lineHeight: 1.1, letterSpacing: '-0.02em' }}>
                {item.value}
              </p>
            </div>
          ))}
        </section>

        <section style={{ marginBottom: '4rem' }}>
          <p className="numu-label" style={{ marginBottom: '1.2rem' }}>Applications</p>
          <div
            style={{
              display: 'grid',
              gap: '1rem',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
            }}
          >
            {page.applications.map((application, index) => (
              <article
                key={application.title}
                style={{
                  padding: '1.4rem',
                  border: '1px solid rgba(26,23,20,0.1)',
                  backgroundColor: index === 0 ? 'rgba(198,106,63,0.07)' : 'rgba(255,255,255,0.42)',
                }}
              >
                <p
                  style={{
                    fontSize: '0.8125rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.14em',
                    color: 'var(--ink-secondary)',
                    marginBottom: 10,
                  }}
                >
                  Use case {index + 1}
                </p>
                <h2
                  className="font-display"
                  style={{ fontSize: '1.55rem', lineHeight: 1.08, letterSpacing: '-0.025em', marginBottom: 12 }}
                >
                  {application.title}
                </h2>
                <p className="numu-copy">
                  {application.description}
                </p>
              </article>
            ))}
          </div>
        </section>

        <section
          style={{
            display: 'grid',
            gap: '1.5rem',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            marginBottom: '4rem',
          }}
        >
          {page.sections.map((section) => (
            <article
              key={section.title}
              style={{
                paddingTop: '1.5rem',
                borderTop: '1px solid rgba(26,23,20,0.14)',
              }}
            >
              <h2
                className="font-display"
                style={{ fontSize: '1.9rem', lineHeight: 1.08, letterSpacing: '-0.03em', marginBottom: '1rem' }}
              >
                {section.title}
              </h2>
              {section.paragraphs.map((paragraph) => (
                <p
                  key={paragraph} className="numu-copy">
                  {paragraph}
                </p>
              ))}
            </article>
          ))}
        </section>

        <section style={{ marginBottom: '4rem' }}>
          <p className="numu-label" style={{ marginBottom: '1rem' }}>Frequently searched questions</p>
          <div style={{ borderTop: '1px solid rgba(26,23,20,0.14)' }}>
            {page.faq.map((item) => (
              <article
                key={item.question}
                style={{
                  display: 'grid',
                  gap: '0.9rem',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                  padding: '1.2rem 0',
                  borderBottom: '1px solid rgba(26,23,20,0.12)',
                }}
              >
                <h2
                  className="font-display"
                  style={{ fontSize: '1.3rem', lineHeight: 1.15, letterSpacing: '-0.02em', margin: 0 }}
                >
                  {item.question}
                </h2>
                <p className="numu-copy">
                  {item.answer}
                </p>
              </article>
            ))}
          </div>
        </section>

        <section
          style={{
            paddingTop: '1.6rem',
            borderTop: '1px solid rgba(26,23,20,0.14)',
          }}
        >
          <p className="numu-label" style={{ marginBottom: '1rem' }}>Related search paths</p>
          <div
            style={{
              display: 'grid',
              gap: '1rem',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
            }}
          >
            {page.relatedLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                style={{
                  display: 'block',
                  padding: '1.2rem',
                  border: '1px solid rgba(26,23,20,0.1)',
                  backgroundColor: 'rgba(255,255,255,0.4)',
                  color: 'inherit',
                  textDecoration: 'none',
                }}
              >
                <p
                  className="font-display"
                  style={{ fontSize: '1.35rem', lineHeight: 1.08, letterSpacing: '-0.02em', marginBottom: 8 }}
                >
                  {link.title}
                </p>
                <p className="numu-copy">{link.description}</p>
              </Link>
            ))}
          </div>
        </section>
      </div>

      {children}

      {jsonLd.map((item, index) => (
        <script
          key={`${page.slug}-${index}`}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(item) }}
        />
      ))}
    </main>
  )
}
