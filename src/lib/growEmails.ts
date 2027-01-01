import { DEFAULT_SITE_URL, SITE_URL } from '@/lib/site'
import { TEXTURE_KIT_PATH } from '@/lib/textureKit'

// Copy for the "Can Your Packaging Be Grown?" sequence and the request auto-replies.
// Drafts approved in outline by Andy (21 Nov); every line must stay true.

const EMAIL_ASSET_BASE = process.env.EMAIL_ASSET_BASE || 'https://www.numu.bio'
export function guideUrl(token: string | null) {
  return token ? `${SITE_URL}/grow?guide=${encodeURIComponent(token)}` : `${SITE_URL}/grow`
}

const SIGN_OFF_TEXT = 'Andy Cartier\nFounder & CEO, NUMU, Dubai\nandy@numu.bio, www.numu.bio'
const GROW_FOOTER_TEXT = 'You signed up at numu.bio/grow. Reply STOP to unsubscribe. NUMU, Dubai, UAE.'
const REQUEST_FOOTER_TEXT = 'You contacted NUMU through numu.bio. NUMU, Dubai, UAE.'

type Email = { subject: string; text: string; html: string }

export type EmailContent = {
  /** Shown in the inbox list after the subject. */
  preview: string
  title: string
  /** File in public/email, 1200 x 900 (header: the logo alone, 1040 x 300). The logo sits on cream inside the picture, so dark mode cannot hide it. */
  image?: 'kit' | 'project' | 'samples' | 'packaging' | 'tile' | 'header'
  imageAlt?: string
  paragraphs: string[]
  /** Label and value rows above the button. Values are HTML: escape anything a visitor typed. */
  facts?: [string, string][]
  /** A smaller picture above the facts. Give it a transparent ground, so dark mode shows no second square. */
  figure?: { src: string; alt: string; width: number }
  /** The figure stands above the title instead. */
  figureFirst?: boolean
  button?: { label: string; href: string }
  /** Shown below the button. */
  after?: string[]
  footer: string
  /** Own rows after the text, for mail to NUMU itself. */
  appendix?: { html: string; text: string }
  /** False for mail to NUMU itself, which needs no signature. */
  signed?: boolean
  tileMail?: boolean
}

const SANS = 'Helvetica,Arial,sans-serif'
const SERIF = "Georgia,'Times New Roman',serif"

/**
 * The one visitor email template. Mail apps recolour backgrounds in dark mode, so there is a single
 * background, no nested panel, and nothing that depends on two shades staying different.
 */
export function visitorEmail(c: EmailContent): Pick<Email, 'text' | 'html'> {
  const p = (text: string) => `<p style="margin:0 0 18px;font-family:${SANS};font-size:16px;line-height:26px;color:#3d352c;">${text}</p>`
  const button = c.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:10px 0 30px;"><tr><td bgcolor="#1a1714" style="background-color:#1a1714;border:1px solid #8a7f72;"><a href="${c.button.href}" style="display:inline-block;padding:17px 30px;font-family:${SANS};font-size:16px;line-height:20px;font-weight:bold;color:#f5f1e8;text-decoration:none;">${c.button.label}</a></td></tr></table>`
    : ''
  const figure = c.figure
    ? `<img src="${c.figure.src}" width="${c.figure.width}" alt="${c.figure.alt}" style="display:block;width:${c.figure.width}px;max-width:100%;height:auto;border:0;margin:0 0 18px;font-family:${SANS};font-size:14px;line-height:20px;color:#62584d;">`
    : ''
  const cell = `padding:11px 0;border-top:1px solid #8a7f72;font-family:${SANS};font-size:15px;line-height:22px;vertical-align:top;text-align:left;`
  const facts = c.facts?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:6px 0 26px;">${c.facts.map(([k, v]) => `<tr><td width="128" valign="top" style="${cell}width:128px;color:#62584d;">${k}</td><td valign="top" style="${cell}padding-left:14px;color:#1a1714;word-break:break-word;">${v}</td></tr>`).join('')}</table>`
    : ''
  const home = c.tileMail ? `${DEFAULT_SITE_URL}/` : 'https://www.numu.bio'
  const assetBase = c.tileMail ? DEFAULT_SITE_URL : EMAIL_ASSET_BASE
  const hero = c.image
    ? `<tr><td><a href="${home}" style="text-decoration:none;"><img src="${assetBase}/email/numu-email-${c.image}.jpg" width="600" alt="${c.imageAlt ? `NUMU. ${c.imageAlt}` : 'NUMU'}" style="display:block;width:100%;max-width:600px;height:auto;border:0;font-family:${SERIF};font-size:20px;color:#1a1714;"></a></td></tr>\n`
    : ''
  const signOff = c.tileMail ? `Andy Cartier\nFounder & CEO, NUMU, Dubai\n${home}` : SIGN_OFF_TEXT
  const signature = c.signed === false ? '' : `<tr><td class="pad" align="left" style="padding:14px 28px 44px;">
<p style="margin:0;font-family:${SERIF};font-size:20px;line-height:26px;color:#1a1714;">Andy Cartier</p>
<p style="margin:2px 0 0;font-family:${SANS};font-size:14px;line-height:22px;color:#62584d;">Founder &amp; CEO, NUMU, Dubai<br>${c.tileMail ? '' : '<a href="mailto:andy@numu.bio" style="color:#62584d;">andy@numu.bio</a> &nbsp; '}<a href="${home}" style="color:#62584d;">numu.bio</a></p>
</td></tr>\n`
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">
<title>${c.title}</title>
<style>:root{color-scheme:light only;supported-color-schemes:light only}@media (max-width:480px){.pad{padding-left:24px!important;padding-right:24px!important}.title{font-size:30px!important;line-height:35px!important}}</style>
</head>
<body bgcolor="#f5f1e8" style="margin:0;padding:0;background-color:#f5f1e8;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${c.preview}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f5f1e8" style="background-color:#f5f1e8;"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
${hero}<tr><td class="pad" align="left" style="padding:${c.figureFirst ? 28 : 40}px 28px 8px;">
${c.figureFirst ? figure : ''}<h1 class="title" style="margin:0 0 22px;font-family:${SERIF};font-size:36px;line-height:41px;font-weight:normal;letter-spacing:-0.4px;color:#1a1714;">${c.title}</h1>
${c.paragraphs.map(p).join('\n')}
${c.figureFirst ? '' : figure}${facts}${button}
${(c.after ?? []).map(p).join('\n')}${c.appendix ? `${c.appendix.html}<div style="height:28px;line-height:28px;">&nbsp;</div>` : ''}
</td></tr>
${signature}<tr><td class="pad" align="left" style="padding:0 28px 40px;">
<p style="margin:0;padding:18px 0 0;border-top:1px solid #8a7f72;font-family:${SANS};font-size:13px;line-height:20px;color:#62584d;">${c.footer}</p>
</td></tr>
</table>
</td></tr></table>
</body>
</html>`
  // A link keeps its address in the plain text, unless the address is already what the reader sees.
  const strip = (t: string) => t.replace(/<a href="(https?:[^"]+)"[^>]*>([^<]*)<\/a>/g, (_, href, words) => (href.includes(words) ? words : `${words} (${href})`))
    .replace(/<br>/g, '\n').replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  const text = [
    strip(c.title), ...c.paragraphs.map(strip), ...(c.facts?.length ? [c.facts.map(([k, v]) => `${strip(k)}: ${strip(v)}`).join('\n')] : []),
    ...(c.button ? [`${c.button.label}: ${strip(c.button.href)}`] : []), ...(c.after ?? []).map(strip), ...(c.appendix ? [c.appendix.text] : []), ...(c.signed === false ? [] : [signOff]), c.footer,
  ].join('\n\n')
  return { text, html }
}

// Day 2 and day 4 by default. Minute timing (screenshot evidence) applies only to the
// addresses listed in GROW_FAST_SEQUENCE_EMAILS, so real subscribers always get days.
export function growDelays(email: string) {
  const fast = (process.env.GROW_FAST_SEQUENCE_EMAILS ?? '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean)
  const unitMs = fast.includes(email.toLowerCase()) ? 60_000 : 86_400_000
  return { second: 2 * unitMs, third: 4 * unitMs, fast: unitMs === 60_000 }
}

export function deadlineLabel(signupAt: Date) {
  const deadline = new Date(signupAt.getTime() + 7 * 86_400_000)
  return deadline.toLocaleDateString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Dubai',
  })
}

export function growEmailOne(link: string): Email {
  return {
    subject: 'Your packaging assessment is ready',
    ...visitorEmail({
      preview: 'A fit score and a brief for your team, in five minutes.',
      title: 'Your packaging assessment is ready',
      image: 'packaging',
      imageAlt: 'Close view of the grown PALMYCO surface',
      paragraphs: ['Thanks for signing up. Pick one product with a foam or plastic insert. In five minutes, get a fit score and a brief you can share with your team.'],
      button: { label: 'Open my assessment', href: link },
      after: ['Keep this link to return on another device.'],
      footer: GROW_FOOTER_TEXT,
    }),
  }
}

export function growEmailTwo(): Email {
  return {
    subject: 'Which insert could you replace first?',
    ...visitorEmail({
      preview: 'A seasonal gift set with a simple shape is a good first candidate.',
      title: 'Which insert could you replace first?',
      image: 'packaging',
      imageAlt: 'Close view of the grown PALMYCO surface',
      paragraphs: [
        'To cut single-use plastic, start with one insert. A seasonal gift set with a simple shape is a good first candidate.',
        'Check what the insert protects today. Does it keep the product from shifting or protect a fragile edge?',
        'Reply with a photo you can share and your product’s dimensions. I’ll create a bespoke visual showing how a grown insert could fit your product, with your branding.',
      ],
      footer: GROW_FOOTER_TEXT,
    }),
  }
}

export function growEmailThree(signupAt: Date): Email {
  return {
    subject: 'Ready to try a grown insert?',
    ...visitorEmail({
      preview: 'A sample box or a prototype for one product.',
      title: 'Ready to try a grown insert?',
      image: 'samples',
      imageAlt: 'Grown PALMYCO samples held in the hand',
      paragraphs: [
        '<strong>Free PALMYCO sample box.</strong> Score 4/10 or higher on a product with a foam or plastic insert to request one. Five are available per month, subject to confirmation.',
        '<strong>Fit Sprint, AED 500.</strong> A bespoke prototype for one product in 4 to 5 weeks. The fee is credited in full against your first order, subject to production capacity.',
        `Reply by ${deadlineLabel(signupAt)} with your product and tell me if you’d like a sample box or a prototype.`,
      ],
      footer: GROW_FOOTER_TEXT,
    }),
  }
}

// Automatic replies to website requests.
export function requestAutoReply(requestType: 'project' | 'samples'): Email {
  return requestType === 'samples'
    ? {
        subject: 'We received your sample request',
        ...visitorEmail({
          preview: 'I will reply personally to confirm which samples fit your project.',
          title: 'We received your sample request',
          image: 'samples',
          imageAlt: 'Grown PALMYCO samples held in the hand',
          paragraphs: [
            'Thank you. Your request has reached me directly, and I will reply personally to confirm which samples fit your project.',
            'To help me prepare, reply with your project, the application you have in mind (surfaces, lighting, objects or packaging) and the city for delivery.',
          ],
          footer: REQUEST_FOOTER_TEXT,
        }),
      }
    : {
        subject: 'We received your project inquiry',
        ...visitorEmail({
          preview: 'I will reply personally.',
          title: 'We received your project inquiry',
          image: 'project',
          imageAlt: 'FOLD panel on moss, showing its grown relief',
          paragraphs: [
            'Thank you for reaching out to NUMU. Your project inquiry has reached me directly, and I will reply personally.',
            'To help me prepare, reply with the project type, location, approximate size and timeline.',
          ],
          footer: REQUEST_FOOTER_TEXT,
        }),
      }
}

export function textureKitEmail(): Email {
  return {
    subject: 'Your PALMYCO texture kit',
    ...visitorEmail({
      preview: 'Seamless 2K colour, height and normal maps, ready for your render.',
      title: 'Your PALMYCO texture kit',
      image: 'kit',
      imageAlt: 'The PALMYCO texture, flat and in raking light',
      paragraphs: ['Three seamless 2K maps for your render: colour, height and normal. A one-page note explains how to set them up.'],
      button: { label: 'Download the kit', href: `${SITE_URL}${TEXTURE_KIT_PATH}` },
      after: ['If you place it in a project, reply with the render. I would like to see it, and I can tell you what is feasible to grow.'],
      footer: 'You asked for this kit at numu.bio. We do not add you to a newsletter. NUMU, Dubai, UAE.',
    }),
  }
}
