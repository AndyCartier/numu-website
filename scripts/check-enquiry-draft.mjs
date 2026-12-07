// Run against a local server: NUMU_TEST_BASE_URL=http://127.0.0.1:3217 node scripts/check-enquiry-draft.mjs
// Every POST is intercepted; this test never creates a real enquiry or sends email.
import puppeteer from 'puppeteer'
import assert from 'node:assert/strict'
const base = process.env.NUMU_TEST_BASE_URL || 'http://127.0.0.1:3000'
assert(['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname), 'Use a local test server')
const browser = await puppeteer.launch({ headless: true })
try {
  const page = await browser.newPage()
  await page.setRequestInterception(true)
  page.on('request', request => {
    if (request.method() === 'POST') {
      if (new URL(request.url()).pathname === '/api/shop/inquiry') return request.respond({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
      return request.abort()
    }
    return request.continue()
  })
  await page.goto(`${base}/shop/fold#inquiry`)
  await page.waitForSelector('#inquiry input[name=name]')
  await page.type('#inquiry input[name=name]', 'Local draft test')
  await page.type('#inquiry input[name=email]', 'test@example.invalid')
  await page.type('#inquiry textarea', 'Please discuss a sample for our project.')
  await Promise.all([page.waitForNavigation(), page.click('a[href="/fold"].review-link')])
  await page.goBack()
  await page.waitForFunction(() => document.querySelector('#inquiry input[name=name]')?.value === 'Local draft test')
  assert.equal(await page.$eval('#inquiry textarea', el => el.value), 'Please discuss a sample for our project.')
  await page.$eval('#inquiry form', form => form.requestSubmit())
  await page.waitForFunction(() => document.body.textContent.includes('Thank you. Your inquiry about FOLD has reached NUMU.'))
  assert.equal(await page.evaluate(() => sessionStorage.getItem('numu-enquiry:v1:fold')), null)
  console.log('PASS: enquiry draft survives details/back navigation and clears after intercepted success. No real submission.')
} finally { await browser.close() }
