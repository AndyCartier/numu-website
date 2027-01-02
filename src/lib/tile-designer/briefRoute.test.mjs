// node --test src/lib/tile-designer/briefRoute.test.mjs
// POST /api/tile-brief and /api/tile-lead with a fake database and a fake mail service: nothing leaves this process.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import ts from 'typescript'

const src = new URL('../../', import.meta.url)
const FAKE_RESEND = `data:text/javascript,${encodeURIComponent('export class Resend { emails = { send: async m => globalThis.fakeSend(m) } }')}`
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === '@/lib/tile-designer/leadFlags' && ctx.parentURL?.endsWith('?off')) {
      return next(new URL('./leadFlags.ts?off', import.meta.url).href, ctx)
    }
    if (spec === 'resend') return { url: FAKE_RESEND, shortCircuit: true }
    if (spec === 'next/server') return next('next/server.js', ctx)
    if (spec.startsWith('@/')) return next(new URL(`${spec.slice(2)}.ts`, src).href, ctx)
    if (spec.startsWith('.') && !/\.[cm]?[jt]s(?:\?|$)/.test(spec)) {
      try { return next(`${spec}.ts`, ctx) } catch { /* fall through */ }
    }
    return next(spec, ctx)
  },
  // One shared file uses constructor parameter properties, which Node cannot strip: TypeScript compiles it.
  load(url, ctx, next) {
    if (!url.endsWith('/requestSecurity.ts')) return next(url, ctx)
    const source = ts.transpileModule(readFileSync(new URL(url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
    return { format: 'module', source, shortCircuit: true }
  },
})

// Hosted, so the shared rate limit is used too. Every value here is invented.
Object.assign(process.env, {
  NODE_ENV: 'production', NEXT_PUBLIC_TILE_EMAIL_MY_DESIGN: 'off',
  SITE_URL: 'https://preview.example', EMAIL_ASSET_BASE: 'https://assets.example',
  VERCEL: '1', NEXT_PUBLIC_SUPABASE_URL: 'https://database.example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'synthetic-test-only' })
const { POST: POST_OFF } = await import('../../app/api/tile-lead/route.ts?off')
process.env.NEXT_PUBLIC_TILE_EMAIL_MY_DESIGN = 'on'
const { POST } = await import('../../app/api/tile-brief/route.ts')
const { POST: POST_PACK } = await import('../../app/api/tile-lead/route.ts')
const E = await import('./briefEmail.ts')
const { DESIGN_TERMS_VERSION } = await import('./designTerms.ts')
const { defaultDesignShape, FAMILIES } = await import('./families.ts')
const { defaultWall } = await import('./arrangement.ts')

const jpeg = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200)]).toString('base64')}`
const design = { v: 2, shape: defaultDesignShape(), size: { outline: 'square', widthMm: 300, heightMm: 300 }, wall: defaultWall() }
const brief = {
  name: "Layla O'Neil", email: 'layla@studio.example', company: 'Studio <b>', phone: '+971 50 000 0000', projectType: 'Hospitality', location: 'Dubai',
  wallSize: '15 to 40 m²', timing: 'Within 3 months', message: 'Lobby wall\nbehind the desk', design, finishMap: { cols: 2, rows: 1, cells: { '0,0': 'ivory', '1,0': 'rust' } },
  images: { tile: jpeg, room: jpeg }, wallMm: [3000, 2400], termsAccepted: true, designTerms: DESIGN_TERMS_VERSION,
}

let ip = 0
function world({ database = true, mail = true } = {}) {
  const w = { rows: [], sent: [], quotas: [] }
  globalThis.fetch = async (url, init) => {
    if (!database) throw new Error('unreachable')
    if (String(url).endsWith('/rpc/take_website_rate_limit')) {
      const quota = JSON.parse(init.body)
      w.quotas.push(quota)
      const hits = w.quotas.filter(q => q.p_key === quota.p_key).length
      return Response.json({ allowed: hits <= quota.p_limit, retry_after: 600 })
    }
    assert.match(String(url), /^https:\/\/database\.example\.invalid\/rest\/v1\/leads$/)
    w.rows.push(JSON.parse(init.body))
    return new Response(null, { status: 201 })
  }
  globalThis.fakeSend = async m => { if (!mail) return { error: { name: 'down', message: 'down' } }; w.sent.push(m); return { data: { id: 'x' }, error: null } }
  process.env.RESEND_API_KEY = 'synthetic-test-only'
  return w
}
const send = async (post, body, visitor = ++ip) => {
  const res = await post(new Request('https://request.example/api/x', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://request.example', 'x-vercel-forwarded-for': `192.0.2.${visitor}` }, body: JSON.stringify(body) }))
  return { status: res.status, body: await res.json() }
}

function checkLinks(mail) {
  const links = [...mail.html.matchAll(/href="([^"]+)"/g)].map(m => m[1])
  const urls = mail.text.match(/https?:\/\/\S+/g) ?? []
  assert.ok(links.length && urls.length)
  assert.ok(links.some(link => link.includes('/design-your-tile')))
  assert.doesNotMatch(mail.text, /(?<!https:\/\/www\.)numu\.bio/)
  for (const link of [...links, ...urls]) assert.ok(link.startsWith('https://www.numu.bio/'), link)
  assert.doesNotMatch(mail.html + mail.text, /(?:request|preview|assets)\.example/)
}

test('production with the switch off returns 404 before storage or mail', async () => {
  const w = world()
  assert.equal((await send(POST_OFF, brief)).status, 404)
  assert.equal(w.quotas.length + w.rows.length + w.sent.length, 0)
})

test('each hosted route limits a visitor to five requests per 600 seconds', async () => {
  for (const post of [POST, POST_PACK]) {
    const w = world()
    const visitor = ++ip
    for (let n = 1; n <= 6; n++) {
      assert.equal((await send(post, { website: 'trap' }, visitor)).status, n <= 5 ? 200 : 429)
    }
    assert.equal((await send(post, { website: 'trap' })).status, 200)
    assert.equal(w.quotas.length, 7)
    assert.ok(w.quotas.every(q => q.p_limit === 5 && q.p_window_seconds === 600))
  }
})

test('a failed shared limiter stops the design pack before sending', async () => {
  const w = world({ database: false })
  assert.equal((await send(POST_PACK, brief)).status, 503)
  assert.equal(w.rows.length + w.sent.length, 0)
})

test('a brief requires explicit acceptance of the design terms', async () => {
  for (const termsAccepted of [undefined, false, 'true']) {
    const w = world()
    assert.equal((await send(POST, { ...brief, termsAccepted })).status, 400)
    assert.equal(w.rows.length + w.sent.length, 0)
  }
  world()
  assert.equal((await send(POST, { ...brief, termsAccepted: true })).status, 200)
})

test('a brief without the current design terms is refused before storage or mail', async () => {
  for (const designTerms of [undefined, true, 'older-version']) {
    const w = world()
    assert.equal((await send(POST, { ...brief, designTerms })).status, 400)
    assert.equal(w.rows.length + w.sent.length, 0)
  }
})

test('the lead records the terms version, and showing the design only when agreed', async () => {
  for (const [mayShow, line] of [[true, 'MAY PUBLISH'], [undefined, 'DO NOT PUBLISH'], ['yes', 'DO NOT PUBLISH']]) {
    const w = world()
    assert.equal((await send(POST, { ...brief, mayShow })).status, 200)
    assert.ok(w.rows[0].notes.includes(`Design terms: accepted, version ${DESIGN_TERMS_VERSION}`))
    assert.ok(w.rows[0].notes.startsWith(`${line}. `))
    assert.ok(w.sent[0].subject.startsWith(`${line} | New tile brief`))
    assert.ok(w.sent[0].text.includes(`${line}. `) && w.sent[0].html.includes(`${line}. `))
    assert.ok(w.sent[0].attachments.every(a => a.filename.startsWith('DO-NOT-PUBLISH-') === (line === 'DO NOT PUBLISH')))
    assert.doesNotMatch(w.sent[1].subject + w.sent[1].html + w.sent[1].text, /PUBLISH/)
  }
})

test('a brief is stored with its permission, then NUMU and the visitor are emailed', async () => {
  const w = world()
  assert.deepEqual(await send(POST, brief), { status: 200, body: { ok: true, copySent: true } })
  assert.equal(w.rows.length, 1)
  const row = w.rows[0]
  assert.equal(row.source, 'website-project')
  assert.equal(row.email, 'layla@studio.example')
  assert.match(row.notes, /^DO NOT PUBLISH\. .*\nWebsite request: tile_brief\. Page source tag: tile-designer\. Submitted \S+Z\. Permission: reply to this request only\./)
  assert.match(row.notes, /City: Dubai/)
  const [team, visitor] = w.sent
  assert.equal(team.subject.startsWith("DO NOT PUBLISH | New tile brief: Layla O'Neil, Hospitality, Dubai, study "), true)
  for (const part of ["Name: Layla O'Neil", 'Company: Studio <b>', 'Project: Hospitality', 'City: Dubai', 'Timing: Within 3 months', 'Wall entered: 3 × 2.4 m:', 'Open the design: https://', 'Permission: reply', 'Saved as lead: yes']) assert.ok(team.text.includes(part), part)
  assert.ok(!team.html.includes('Studio <b>') && team.html.includes('Studio &lt;b&gt;'))
  checkLinks(visitor)
  assert.match(visitor.text, /Thank you, Layla\./)
  assert.doesNotMatch(visitor.html + visitor.text, /Neil|Lobby wall|Studio &lt;/)
  assert.deepEqual(visitor.to, ['layla@studio.example'])
  assert.ok(visitor.text.includes("We'll review your design and reply with next steps."))
  assert.match(visitor.text, /Your wall: 3 × 2\.4 m: \d+ whole tiles, [\d.]+ m²/)
  // The visitor's copy carries the server's drawing only, never a picture from the browser.
  assert.deepEqual(visitor.attachments.map(a => a.filename), ['tile.png'])
  assert.notEqual(visitor.attachments[0].content, jpeg.split(',')[1])
  for (const m of [team, visitor]) assert.ok(!/\u2014|undefined|Studio Cartier/.test(m.subject + m.html + m.text))
})

test('lead notes are one labelled fact per line, in a fixed order, with empty facts left out', async () => {
  const w = world()
  await send(POST, { ...brief, mould: { ok: true }, name: 'Omar Invented', email: 'omar@atelier.example', company: 'Invented Atelier' })
  await send(POST, { ...brief, mould: { ok: true }, name: 'Nadia Invented', email: 'nadia.invented@gmail.com', company: '', phone: '', timing: '', message: '' })
  const labels = row => row.notes.split('\n').slice(2).map(line => line.split(':')[0])
  assert.deepEqual(labels(w.rows[0]), ['Name', 'Company', 'Email', 'Phone', 'City', 'Project', 'Wall size', 'Wall entered', 'Timing', 'Design', 'Message', 'Design terms', 'Design link'])
  assert.equal(w.rows[0].company, 'Invented Atelier')
  assert.match(w.rows[0].notes, /\nMessage: Lobby wall behind the desk\n/)
  assert.deepEqual(labels(w.rows[1]), ['Name', 'Email', 'City', 'Project', 'Wall size', 'Wall entered', 'Design', 'Design terms', 'Design link'])
  assert.equal(w.rows[1].company, 'Unknown (website request)')
  assert.ok(!w.rows[1].notes.includes('not given'))
  // The team email reads in the same order.
  const team = w.sent[0].text
  const at = ['Name:', 'Company:', 'Email:', 'Phone:', 'City:', 'Project:', 'Wall size:', 'Timing:', 'Design:', 'Message:'].map(label => team.indexOf(`\n${label}`))
  assert.ok(at.every((n, i) => n > (at[i - 1] ?? -1)), String(at))
  if (process.env.SHOW_NOTES) console.log(w.rows[0].notes)
})

test('with the database down the brief still reaches NUMU, and says it was not saved', async () => {
  const w = world({ database: false })
  assert.deepEqual(await send(POST, brief), { status: 200, body: { ok: true, copySent: true } })
  assert.equal(w.sent.length, 2)
  assert.match(w.sent[0].text, /Saved as lead: NO/)
})

test('with mail down the lead is kept; with both down the visitor is told it failed', async () => {
  const kept = world({ mail: false })
  assert.deepEqual(await send(POST, brief), { status: 200, body: { ok: true, copySent: false } })
  assert.equal(kept.rows.length, 1)
  world({ mail: false, database: false })
  assert.equal((await send(POST, brief)).status, 502)
})

test('the honeypot stores and sends nothing, and does not look like a confirmed brief', async () => {
  const w = world()
  assert.deepEqual(await send(POST, { ...brief, website: 'x' }), { status: 200, body: { ok: true } })
  assert.equal(w.rows.length + w.sent.length, 0)
})

test('the design pack ignores browser pictures and stores its permission', async () => {
  const w = world()
  const r = await send(POST_PACK, { ...brief, role: 'An architect', room: 'fake-room', light: 'fake-light', wall: { cols: 2, rows: 1, counts: { ivory: 2, rust: 0, dark: 0 } } })
  assert.deepEqual(r, { status: 200, body: { ok: true, sent: true } })
  assert.match(w.rows[0].notes, /Permission: one email with the design/)
  const [pack, team] = w.sent
  checkLinks(pack)
  assert.doesNotMatch(pack.subject + pack.html + pack.text, /Layla|Neil|An architect|fake-room|fake-light|Lobby wall|data:image/i)
  assert.deepEqual([...pack.html.matchAll(/<img src="([^"]+)"/g)].map(m => m[1]), ['cid:tile-image'])
  assert.match(team.text, /Layla/)
  assert.match(team.text, /An architect/)
  assert.notEqual(pack.attachments[0].content, jpeg.split(',')[1])
  assert.deepEqual(w.sent[0].attachments.map(a => a.filename), ['tile.png'])
  assert.match(w.sent[0].text, /Wall shown: 2 whole tiles, 0\.18 m²/)
})

test('a failed pack email keeps the lead and still attempts the team copy', async () => {
  const w = world()
  const sendTeam = globalThis.fakeSend
  globalThis.fakeSend = async m => m.to.includes(brief.email) ? { error: { name: 'down' } } : sendTeam(m)
  assert.deepEqual(await send(POST_PACK, brief), { status: 200, body: { ok: true, sent: false } })
  assert.equal(w.rows.length, 1)
  assert.equal(w.sent.length, 1)
  assert.equal(w.sent[0].replyTo, brief.email)
})

test('every shape family has a name in the emails', () => {
  for (const f of FAMILIES) {
    const clean = { ...brief, design: { ...design, shape: { ...design.shape, primary: f.id, secondary: f.id === 'cell' ? 'arc' : 'cell', blend: 0.4 } }, designLink: 'https://x.example', mould: { ok: true, notes: [] }, finishMap: { ...brief.finishMap, counts: { ivory: 1, rust: 1, dark: 0 } }, hasPhoto: false }
    assert.ok(E.buildNumuEmail(clean).text.includes(`Shape: ${f.name} blended with`), f.id)
  }
})

test('brief choices survive validation in notes and team mail, and may be omitted', async () => {
  for (const timing of ['Exploring', 'Just exploring', 'Within 3 months', 'Within 6 months', 'Later', '', undefined, 'unknown']) {
    const w = world()
    const accepted = timing && timing !== 'unknown'
    const wallSize = accepted ? 'Not sure yet' : timing
    assert.equal((await send(POST, { ...brief, timing, wallSize })).status, 200)
    const [team] = w.sent
    for (const output of [w.rows[0].notes, team.text, team.html]) {
      if (accepted) {
        assert.ok(output.includes(timing === 'Exploring' ? 'Just exploring' : timing))
        assert.ok(output.includes(wallSize))
      } else {
        assert.doesNotMatch(output, /Timing|Wall size/)
      }
    }
  }
})

test('the saved lead keeps the whole design link, and the pack states the entered wall and a readable sheet link', async () => {
  const w = world()
  const long = { ...brief, message: 'x'.repeat(2000), company: 'y'.repeat(120) }
  await send(POST, long)
  const link = w.sent[0].text.match(/Open the design: (\S+)/)[1]
  assert.ok(w.rows[0].notes.endsWith(`Design link: ${link}`))
  const p = world()
  await send(POST_PACK, { email: 'layla@studio.example', design, wall: { cols: 2, rows: 2, counts: { ivory: 4, rust: 0, dark: 0 }, wallWidthMm: 3000, wallHeightMm: 2400 } })
  const [pack, team] = p.sent
  assert.match(pack.text, /Your wall: 3 × 2\.4 m: \d+ whole tiles/)
  assert.match(pack.text, /open the design sheet \(https:\/\/www\.numu\.bio\/design-your-tile\/sheet\?\S+\)/)
  assert.match(team.text, /Wall entered: 3 × 2\.4 m, \d+ whole tiles/)
  assert.match(team.text, /Wait for their reply/)
})

test('links in the lead and the emails open on the wall, room and light that were sent', async () => {
  const view = { wallMm: [4200, 2650], fit: true, room: 'lobby', light: 'evening' }, tail = '&w=4200x2650&fit=1&r=lobby&l=evening'
  let w = world()
  await send(POST, { ...brief, wallMm: view.wallMm, view: { ...view, wallMm: [900, 900] } })
  assert.ok(w.rows[0].notes.trimEnd().endsWith(tail))
  for (const m of w.sent) assert.ok(m.text.includes(tail) && m.html.includes(tail.replaceAll('&', '&amp;')))
  w = world()
  await send(POST_PACK, { email: 'kai@studio.example', design, room: 'lobby', light: 'evening', view: { ...view, room: '"><b>' },
    wall: { cols: 4, rows: 2, counts: { ivory: 8, rust: 0, dark: 0 }, wallWidthMm: 4200, wallHeightMm: 2650 } })
  assert.ok(w.sent[0].text.includes('&w=4200x2650&fit=1&l=evening'))
  assert.match(w.sent[0].text, /\/sheet\?d=[^\s)]+&r=lobby&l=evening&w=4200x2650&fit=1/)
  assert.ok(w.sent.every(m => !m.html.includes('<b>')))
})

test('the confirmation opens with the tile the visitor designed; the stock tile only stands in for it', async () => {
  const w = world()
  await send(POST, brief)
  const { html } = w.sent[1]
  const own = html.indexOf(`cid:${E.CID_TILE}`)
  assert.ok(own > 0 && own < html.indexOf('<h1'))
  assert.ok(html.includes('numu-email-header.jpg') && !html.includes('numu-email-tile.jpg'))
  const stock = E.buildVisitorEmail({ ...brief, mayShow: false, designLink: 'https://x.example/', finishMap: { ...brief.finishMap, counts: { ivory: 1, rust: 1, dark: 0 } } }, false).html
  assert.ok(stock.includes('numu-email-tile.jpg') && !stock.includes('cid:'))
})
