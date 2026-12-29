// node --test src/components/invite/inviteRules.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { READING_SECONDS, SCROLL_FRESH_SECONDS, isReading, mayInvite } from './inviteRules.ts'

const clear = { seconds: READING_SECONDS, seenBefore: false, formTouched: false, contactClicked: false, cookieQuestion: false, formInView: false, overlayOpen: false }

test('only active reading of FOLD counts', () => {
  assert.equal(isReading({ visible: true, inFold: true, sinceScroll: 2 }), true)
  assert.equal(isReading({ visible: false, inFold: true, sinceScroll: 2 }), false)
  assert.equal(isReading({ visible: true, inFold: false, sinceScroll: 2 }), false)
  assert.equal(isReading({ visible: true, inFold: true, sinceScroll: SCROLL_FRESH_SECONDS + 1 }), false)
})

test('the card waits its time and any obstacle keeps it away', () => {
  assert.equal(mayInvite(clear), true)
  assert.equal(mayInvite({ ...clear, seconds: READING_SECONDS - 1 }), false)
  for (const key of Object.keys(clear)) if (key !== 'seconds') assert.equal(mayInvite({ ...clear, [key]: true }), false, key)
})
