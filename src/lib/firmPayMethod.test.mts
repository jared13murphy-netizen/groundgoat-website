// Firm "pay by bank account" box (backend firm_bank). Run: node src/lib/firmPayMethod.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readPayMethod, payMethodText, switchTarget, switchLabel, returnMessage, BANK_WAITING_TEXT } from './firmPayMethod.ts'

for (const bad of [null, undefined, 'x', [], 3]) assert.equal(readPayMethod(bad), null)
assert.equal(payMethodText(null), 'Your firm pays by card.')
assert.equal(switchLabel(null), 'Pay by bank account')

const card = readPayMethod({ method: 'card', last4: '4242', bank_accepted: false, bank_waiting_for_deposits: false })
assert.deepEqual(card, { method: 'card', last4: '4242', bankWaiting: false })
assert.equal(payMethodText(card), 'Your firm pays by card ending 4242.')
assert.equal(switchTarget(card), 'bank')
assert.equal(switchLabel(card), 'Pay by bank account')

const bank = readPayMethod({ method: 'bank', last4: '6789', bank_waiting_for_deposits: false })
assert.equal(payMethodText(bank), 'Your firm pays from its bank account ending 6789.')
assert.equal(switchTarget(bank), 'card')
assert.equal(switchLabel(bank), 'Pay by card instead')

const waiting = readPayMethod({ method: 'card', last4: '4242', bank_waiting_for_deposits: true })!
assert.equal(waiting.bankWaiting, true)
assert.match(BANK_WAITING_TEXT, /card keeps paying/)

assert.equal(readPayMethod({ method: 'cash', last4: '<script>' })!.method, null)
assert.equal(readPayMethod({ method: 'card', last4: '<script>' })!.last4, null)

assert.equal(returnMessage('done'), 'Saved. It can take a minute to show here.')
assert.equal(returnMessage('cancelled'), 'Nothing was changed.')
assert.equal(returnMessage(null), null)

// Team page shows the box to the admin, the button is a solid fill.
const comp = readFileSync(new URL('../components/FirmPayMethod.tsx', import.meta.url), 'utf8')
assert.match(comp, /\/api\/firms\/payment-method\/setup/)
assert.match(comp, /btn-primary/)
const page = readFileSync(new URL('../app/account/team/page.tsx', import.meta.url), 'utf8')
assert.match(page, /<FirmPayMethod \/>/)
console.log('firmPayMethod: all checks passed')
