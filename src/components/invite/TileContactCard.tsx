import Link from 'next/link'

/** Beside the contact form, for visitors who do not know what to write. */
export default function TileContactCard() {
  return (
    <Link href="/design-your-tile" className="tile-contact" data-tile-entry="contact">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/tile-designer/invite/contact-phone.webp" alt="" width={900} height={783} loading="lazy" decoding="async" />
      <span className="tile-contact-copy">
        <span>Not sure what to write?</span>
        <strong className="font-display">Design your tile <span aria-hidden="true">→</span></strong>
        <span>Your design can be the brief.</span>
      </span>
    </Link>
  )
}
