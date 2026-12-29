import Image from '@/components/SafariSafeImage'
import Link from 'next/link'

export default function HomeHero() {
  return (
    <section id="fold-introduction" className="numu-home-hero" aria-labelledby="home-heading">
      <div className="numu-home-hero-copy">
        <h1 id="home-heading" className="font-display">Grown materials.<br />Made in Dubai.</h1>
        <p className="font-sans numu-home-hero-intro">NUMU develops mycelium-based surfaces, lighting and objects from regional agricultural fibres.</p>
        <div className="numu-home-hero-actions">
          <a href="#chapter-objects" className="numu-button numu-home-primary">Explore products <span aria-hidden>↓</span></a>
          <Link href="/design-your-tile" className="numu-button" data-tile-entry="hero">Design your tile <span aria-hidden>→</span></Link>
          <a href="#contact" className="numu-button">Discuss a project <span aria-hidden>↓</span></a>
        </div>
        <p className="font-sans numu-home-hero-note">Physical prototypes, material samples and bespoke project enquiries.</p>
      </div>
      <figure className="numu-home-hero-media">
        <Link href="/fold" aria-label="Explore FOLD panel prototypes" className="numu-home-hero-image">
          <Image src="/images/catalogue/fold/fold-moss-hero.jpg" alt="FOLD panel on moss, showing its grown texture and sculptural relief" width={1122} height={1402} priority style={{ width: '100%', height: 'auto', display: 'block' }} sizes="(max-width: 900px) 100vw, 50vw" />
        </Link>
        <figcaption className="font-sans"><Link href="/fold">FOLD <span aria-hidden>↗</span></Link><span>Grown panel prototype · project enquiries</span></figcaption>
      </figure>
    </section>
  )
}
