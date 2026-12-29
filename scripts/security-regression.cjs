// Local-only security regression checks. No live database, lead or email calls.
const fs = require('node:fs')
const vm = require('node:vm')
const assert = require('node:assert/strict')
const ts = require('typescript')
function load(file, { env = {}, fetch: fetchMock, imports = {} } = {}) {
  const exports = {}
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  vm.runInNewContext(code, { exports, require: name => imports[name] ?? require(name), process: { env }, Buffer, URL, Request, Response, Headers, TextDecoder, Uint8Array, AbortSignal, Date, console, fetch: fetchMock ?? (() => { throw new Error('Unexpected network access') }) }, { filename: file })
  return exports
}
const request = body => new Request('http://127.0.0.1/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body })
async function run() {
  const investorEnv = { INVESTOR_PASSWORD: 'synthetic-test-password', INVESTOR_ACCESS_SECRET: 'synthetic-test-signing-secret-at-least-32-characters' }
  const investor = load('src/lib/investorAccess.ts', { env: investorEnv })
  assert(investor.hasInvestorAccessConfigured())
  assert(investor.isValidInvestorCode(investorEnv.INVESTOR_PASSWORD))
  assert(!investor.isValidInvestorCode('incorrect'))
  const issuedAt = Date.now(), access = investor.createInvestorAccessToken(issuedAt)
  assert(investor.hasValidInvestorAccessToken(access, issuedAt))
  assert(!investor.hasValidInvestorAccessToken(access + '0', issuedAt))
  assert(!investor.hasValidInvestorAccessToken(access, issuedAt + 8 * 60 * 60 * 1000))
  assert(!investor.hasValidInvestorAccessToken('legacy-token', issuedAt))
  assert(!load('src/lib/investorAccess.ts').hasInvestorAccessConfigured())
  assert(!load('src/lib/investorAccess.ts', { env: { ...investorEnv, INVESTOR_ACCESS_SECRET: 'short' } }).hasInvestorAccessConfigured())
  assert(!load('src/lib/investorAccess.ts', { env: { ...investorEnv, INVESTOR_PASSWORD: investorEnv.INVESTOR_ACCESS_SECRET } }).hasInvestorAccessConfigured())
  const security = load('src/lib/requestSecurity.ts')
  assert.equal((await security.readJsonObject(request('{"ok":true}'))).ok, true)
  for (const body of ['[]', 'null', '{']) await assert.rejects(security.readJsonObject(request(body)), e => e.status === 400)
  await assert.rejects(security.readJsonObject(new Request('http://localhost', { method: 'POST', body: '{}' })), e => e.status === 415)
  // No Content-Length: actual stream limit still applies.
  await assert.rejects(security.readJsonObject(request(' '.repeat(8193))), e => e.status === 413)
  const lie = request(' '.repeat(8193)); lie.headers.set('content-length', '2')
  await assert.rejects(security.readJsonObject(lie), e => e.status === 413)
  await security.enforceRateLimit(request('{}'), 'local-test', 1)
  const localDenied = await security.enforceRateLimit(request('{}'), 'local-test', 1)
  assert.equal(localDenied.status, 429); assert(Number(localDenied.headers.get('retry-after')) > 0)

  // Two isolated modules use one mocked RPC store; quota is not module-local.
  let count = 0
  const keys = []
  const rpc = async (url, options) => {
    assert.match(url, /\/rpc\/take_website_rate_limit$/)
    const body = JSON.parse(options.body); keys.push(body.p_key)
    return Response.json({ allowed: ++count <= 1, retry_after: 600 })
  }
  const env = { VERCEL: '1', NEXT_PUBLIC_SUPABASE_URL: 'https://database.example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'synthetic-test-only' }
  const a = load('src/lib/requestSecurity.ts', { env, fetch: rpc }), b = load('src/lib/requestSecurity.ts', { env, fetch: rpc })
  const hosted = agent => new Request('https://www.numu.bio/api/contact', { headers: { 'x-vercel-forwarded-for': '192.0.2.1', 'user-agent': agent } })
  assert.equal(await a.enforceRateLimit(hosted('first'), 'contact', 1), null)
  assert.equal((await b.enforceRateLimit(hosted('changed'), 'contact', 1)).status, 429)
  assert.equal(keys[0], keys[1]); assert(!keys[0].includes('192.0.2.1'))
  const down = load('src/lib/requestSecurity.ts', { env, fetch: async () => new Response('', { status: 503 }) })
  await assert.rejects(down.enforceRateLimit(hosted('x'), 'contact', 1), e => e.status === 503)
  // Lead forms opt into a per-instance limit when the shared store is down; others stay closed.
  assert.equal(await down.enforceRateLimit(hosted('x'), 'contact', 1, 600, 'memory'), null)
  assert.equal((await down.enforceRateLimit(hosted('x'), 'contact', 1, 600, 'memory')).status, 429)
  const absent = load('src/lib/requestSecurity.ts', { env: { VERCEL: '1' } })
  await assert.rejects(absent.enforceRateLimit(hosted('x'), 'contact', 1), e => e.status === 503)

  const guide = load('src/lib/guideLink.ts', { env: { GROW_LINK_SECRET: 'synthetic-guide-key-not-a-real-credential' } })
  const now = Date.now(), email = 'test@example.invalid', token = guide.createGuideToken(email, now)
  assert.equal(guide.readGuideToken(token, now), email)
  assert.equal(guide.readGuideToken(token, now + 31 * 86400000), null)
  assert.equal(guide.readGuideToken(token.slice(0, 15) + (token[15] === 'A' ? 'B' : 'A') + token.slice(16), now), null)
  assert.equal(guide.readGuideToken(Buffer.from(email).toString('base64url') + '.legacy'), null)
  assert(!Buffer.from(token.slice(3), 'base64url').toString().includes(email))
  assert.equal(guide.readGuideToken(token + '.extra'), null)

  let summary = ''
  const route = load('src/app/api/grow-score/route.ts', { imports: {
    '@/lib/requestSecurity': { ...security, enforceRateLimit: async () => null },
    '@/lib/guideLink': guide,
    '@/lib/leads': { recordGrowScore: async (_, value) => { summary = value; return true } },
    '@/lib/site': { getAllowedOriginHosts: () => new Set(), isLocalDevelopmentHost: () => true },
  } })
  const submit = body => { const req = request(JSON.stringify(body)); req.headers.set('origin', 'http://127.0.0.1'); return route.POST(req) }
  const result = await submit({ token, score: 10, answers: Array(10).fill(false), product: 'Test' })
  assert.equal(result.status, 200); assert.match(summary, /0\/10/)
  assert.equal((await submit({ token, answers: Array(11).fill(true) })).status, 400)
  assert.equal((await submit({ token, answers: Array(10).fill('yes') })).status, 400)
  console.log('PASS: investor password, signed/expiring sessions and fail-closed configuration; bounded JSON, invalid objects/types, local quota, shared-adapter quota across modules, changed user-agent, fail-closed storage, encrypted/expiring/tamper-resistant guide links, and server-derived score. RPC transport mocked; SQL integration not exercised.')
}
run().catch(error => { console.error(error); process.exit(1) })
