// node --test src/lib/tile-designer/leadPack.test.mjs
// The design pack (leadPack.ts): the facts the email and the sheet share, the sheet link, and the name the
// email may echo. Loads the TypeScript modules directly, as handset.test.mjs does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('@/')) return next(new URL(`../../${spec.slice(2)}.ts`, import.meta.url).href, ctx)
    if (spec.startsWith('.') && !/\.[cm]?[jt]s$/.test(spec)) {
      try { return next(`${spec}.ts`, ctx) } catch { /* fall through */ }
    }
    return next(spec, ctx)
  },
})

const P = await import('./leadPack.ts')
const M = await import('./packEmail.ts')
const S = await import('./share.ts')
const A = await import('./arrangement.ts')
const F = await import('./families.ts')

const design = (over = {}) => ({
  v: 2,
  shape: F.defaultDesignShape(),
  size: { outline: 'square', widthMm: 300, heightMm: 300 },
  wall: A.defaultWall(),
  ...over,
})
const row = (rows, label) => rows.find(r => r[0] === label)?.[1]

test('facts state names, sizes and tones only, with no em dash', () => {
  const rows = P.packFacts(design(), { cols: 8, rows: 5, counts: { ivory: 40, rust: 0, dark: 0 }, wallWidthMm: 2400, wallHeightMm: 1600 })
  assert.equal(row(rows, 'Outline'), 'Square')
  assert.equal(row(rows, 'Size'), '300 × 300 mm')
  assert.match(row(rows, 'Joints'), /mm$/)
  assert.equal(row(rows, 'On the wall shown'), '40 tiles, 8 across and 5 up, on a wall about 2.4 × 1.6 m. White 40')
  for (const [k, v] of rows) assert.ok(!/\u2014/.test(k + v), `em dash in ${k}`)
})

test('hexagons give the size across flats; hand-set tiles are counted', () => {
  const d = design({ size: { outline: 'hexagon', widthMm: 400, heightMm: 400 } })
  d.wall = { ...d.wall, overrides: { '0,0': 'rust', '1,0': 'dark' } }
  const rows = P.packFacts(d)
  assert.equal(row(rows, 'Size'), '400 mm across flats')
  assert.equal(row(rows, 'Tiles set by hand'), '2')
  assert.equal(row(rows, 'On the wall shown'), undefined)
})

test('the sheet link carries the design and only well-formed room ids', () => {
  const d = design()
  const url = new URL(P.sheetLink(d, 'https://numu.bio/', { room: 'lobby', light: 'evening' }))
  assert.equal(url.pathname, '/design-your-tile/sheet')
  assert.deepEqual(S.decodeDesign(url.searchParams.get('d')), S.sanitizeDesign(d))
  assert.deepEqual([...url.searchParams.keys()], ['d', 'r', 'l'])
  assert.equal(url.searchParams.get('r'), 'lobby')
  const bad = new URL(P.sheetLink(d, 'https://numu.bio', { room: '../x', light: '<b>' }))
  assert.equal(bad.searchParams.get('r'), null)
  assert.equal(bad.searchParams.get('l'), null)
})

test('only a plain first name is echoed into the email', () => {
  assert.equal(P.greetingName('Layla Haddad'), 'Layla')
  assert.equal(P.greetingName("O'Neil"), '')
  assert.equal(P.greetingName('É'.repeat(40)), 'É'.repeat(40))
  assert.equal(P.greetingName('A'.repeat(41)), '')
  assert.equal(P.greetingName('visit http://spam.example'), '')
  assert.equal(P.greetingName('www.spam.example'), '')
  assert.equal(P.greetingName('a@b.co'), '')
  assert.equal(P.greetingName(''), '')
})

test('the save-images photo checkbox uses clear wording', async () => {
  const { COPY } = await import('./copy.ts')
  assert.equal(COPY.kit.photo, 'Include my wall photo')
})

test('the pack email says visualisation study and carries both links', () => {
  const d = design()
  const lead = { email: 'a@b.co', name: 'Sam', role: 'An architect', design: d, designLink: S.designLink(d, 'https://numu.bio'), sheetLink: P.sheetLink(d, 'https://numu.bio'), wall: null }
  const mail = M.buildPackEmail(lead)
  assert.match(mail.subject, new RegExp(S.studyCode(d)))
  assert.match(mail.html, /visualisation study/)
  assert.ok(mail.html.includes('cid:tile-image'))
  assert.ok(!mail.html.includes('cid:room-image'), 'no picture from the browser travels in the pack')
  assert.ok(mail.text.includes(lead.designLink) && mail.html.includes('open the design sheet'))
  assert.ok(!/\u2014/.test(mail.html + mail.text))
  const notes = P.leadNotes(lead)
  assert.match(notes, /email only, no brief/)
  assert.match(notes, /Role: An architect/)
  assert.match(notes, /^DO NOT PUBLISH\. .*\nWebsite request: tile_pack\. .*Permission: one email with the design/)
})

test('the design sheet is live independently of email in production', async () => {
  const previous = process.env.NODE_ENV
  try {
    process.env.NODE_ENV = 'production'
    const { LEAD_FLAGS } = await import('./leadFlags.ts?production')
    assert.equal(LEAD_FLAGS.designSheet, true)
    assert.equal(LEAD_FLAGS.emailMyDesign, process.env.NEXT_PUBLIC_TILE_EMAIL_MY_DESIGN === 'on')
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = previous
  }
})

test('"Email me my design" in production needs its own switch, set to exactly "on"', async () => {
  const { NODE_ENV, NEXT_PUBLIC_TILE_EMAIL_MY_DESIGN: was } = process.env
  try {
    process.env.NODE_ENV = 'production'
    for (const [value, on] of [['', false], ['true', false], ['1', false], ['off', false], ['on', true]]) {
      process.env.NEXT_PUBLIC_TILE_EMAIL_MY_DESIGN = value
      const { LEAD_FLAGS } = await import(`./leadFlags.ts?switch=${value}`)
      assert.equal(LEAD_FLAGS.emailMyDesign, on, `value "${value}"`)
      assert.equal(LEAD_FLAGS.offerAfterChanges, false)
      for (const other of ['offerOnRoom', 'offerOnSend', 'teamCopy']) assert.equal(LEAD_FLAGS[other], on, other)
    }
  } finally {
    for (const [k, v] of [['NODE_ENV', NODE_ENV], ['NEXT_PUBLIC_TILE_EMAIL_MY_DESIGN', was]]) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
})

test('the same study label sits outside the picture on both social sizes, the card and the cover', async () => {
  const { specimenWords } = await import('./copy.ts')
  const { drawWallLabel, labelHeight } = await import('../../components/tile-designer/stamp.ts')
  const { POST_SIZE, postPictureSize } = await import('../../components/tile-designer/shareImages.ts')
  const d = design()
  const code = S.studyCode(d)
  const sizes = Object.entries(POST_SIZE).map(([shape, [w, h]]) => [w, h, postPictureSize(shape)[1]])
  for (const [width, height, imageBottom] of [...sizes, [1200, 1500, 1128], [1800, 1800 + labelHeight(1800), 1800]]) {
    const lines = []
    const ctx = {
      save() {}, restore() {}, scale() {}, fillRect() {},
      translate(x, y) { assert.ok(y >= imageBottom) },
      fillText(line) { lines.push(line.trim().replace(/ +/g, ' ')) },
    }
    drawWallLabel({ width, height, getContext: () => ctx }, { ...specimenWords(d), code })
    assert.deepEqual(lines, ['Fluted', 'White · 300 × 300 mm', `VISUALISATION STUDY ${code}`])
  }
})
