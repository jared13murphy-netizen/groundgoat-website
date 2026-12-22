import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buyShownFor, sendSeen, seenPath } from './mailingsFunnel.ts'

assert.equal(seenPath('screen-opened'), '/api/mailings/screen-opened')
assert.equal(seenPath('buy-shown'), '/api/mailings/buy-shown')
// Buy is shown only for a built list with addresses
assert.equal(buyShownFor(null), null)
assert.equal(buyShownFor({ id: 'a', status: 'counting', address_count: 10 }), null)
assert.equal(buyShownFor({ id: 'a', status: 'quoted', address_count: 0 }), null)
assert.equal(buyShownFor({ id: 'a', status: 'paid', address_count: 10 }), null)
assert.equal(buyShownFor({ id: 'a', status: 'quoted', address_count: 10 }), 'a')
// posts once, with the body; a failing server or a throwing fetch never escapes
const calls: [string, RequestInit][] = []
sendSeen(async (u, i) => { calls.push([u, i]) }, 'https://api', 'buy-shown', { order_id: 'a' })
assert.equal(calls.length, 1)
assert.equal(calls[0][0], 'https://api/api/mailings/buy-shown')
assert.equal(calls[0][1].method, 'POST')
assert.equal(calls[0][1].body, '{"order_id":"a"}')
sendSeen(() => Promise.reject(new Error('404')), 'https://api', 'screen-opened')
sendSeen(() => { throw new Error('boom') }, 'https://api', 'screen-opened')
// the panel uses it: once per open, once per list
const src = readFileSync(new URL('../components/map/MailingsPanel.tsx', import.meta.url), 'utf8')
assert.ok(src.includes("sendSeen(fetchWithAuth, API_URL, 'screen-opened')"))
assert.ok(src.includes("buyShownRef.current.has(buyShownId)"))
await new Promise((r) => setTimeout(r, 10))
console.log('PASS mailings funnel')
