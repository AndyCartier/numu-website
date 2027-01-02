import Image from '@/components/SafariSafeImage'
import Link from 'next/link'
import { PRIMARY_NAV_LINKS } from '@/lib/navigation'
import MobileNav from '@/components/MobileNav'
import TileNavButton from '@/components/invite/TileNavButton'

const BORDER = '1px solid rgba(128,128,128,0.15)'

function isActive(href: string, currentPath: string) {
  if (href === '/') return currentPath === '/'
  return currentPath === href || currentPath.startsWith(`${href}/`)
}

/** `tone="dark"` is for full-bleed tools such as the tile designer: near-black bar, white type, logo shown in white. */
export function SubpageNav({ currentPath, tone = 'light' }: { currentPath: string; tone?: 'light' | 'dark' }) {
  const dark = tone === 'dark'
  const onTile = currentPath.startsWith('/design-your-tile')
  return (
    <nav aria-label="Primary navigation" className={`numu-subpage-nav sticky top-0 z-50 px-6 md:px-12 h-16 md:h-20 flex items-center justify-between${dark ? ' is-dark' : ''}`} style={{ borderBottom: dark ? '1px solid #1f1d1b' : BORDER, backgroundColor: dark ? '#0e0d0c' : '#f5f1e8', color: dark ? '#ffffff' : undefined }}>
      <Link href="/" aria-label="Back to NUMU homepage" style={{ display: 'inline-flex', alignItems: 'center' }}>
        <Image
          src="/branding/logo-black-numu.png"
          alt="NUMU"
          width={156}
          height={62}
          className="h-12 md:h-14 w-auto object-contain"
          style={dark ? { filter: 'invert(1)' } : undefined}
          priority
        />
      </Link>
      <div className="flex items-center gap-3 md:gap-5">
        <MobileNav />
        <div className="hidden xl:flex items-center gap-5">
          {PRIMARY_NAV_LINKS.map((link) => {
            const active = isActive(link.href, currentPath)
            return (
              <Link
                key={link.href}
                href={link.href}
                className="font-sans uppercase tracking-[0.14em]"
                style={{
                  fontSize: dark ? '0.75rem' : '0.8125rem',
                  letterSpacing: dark ? undefined : '0.08em',
                  color: dark || active ? 'inherit' : 'var(--ink-secondary)',
                  opacity: dark ? (active ? 0.92 : 0.66) : undefined,
                  textDecoration: 'none',
                }}
              >
                {link.label}
              </Link>
            )
          })}
        </div>
        <Link
          href="/#contact"
          className={`inline-flex min-h-11 items-center font-sans uppercase tracking-[0.14em]${onTile ? '' : ' max-sm:hidden'}`}
          style={{ fontSize: dark ? '0.75rem' : '0.8125rem', color: dark ? 'inherit' : 'var(--ink-secondary)', opacity: dark ? 0.72 : undefined, textDecoration: 'none' }}
        >
          Contact
        </Link>
        {!onTile && <TileNavButton dark={dark} />}
      </div>
    </nav>
  )
}
