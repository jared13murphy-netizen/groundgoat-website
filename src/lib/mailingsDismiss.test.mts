import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dismissIdFor, dismissPath, forgetClosed, isDismissed, markClosed, sendDismiss, wasClosed } from './mailingsDismiss.ts'

// what is dismissed: any list not bought and not being paid
assert.equal(dismissIdFor(null), null)
assert.equal(dismissIdFor({ id: '' , status: 'quoted' }), null)
assert.equal(dismissIdFor({ id: 'a', status: 'quoted' }), 'a')
assert.equal(dismissIdFor({ id: 'a', status: 'counting' }), 'a')
assert.equal(dismissIdFor({ id: 'a', status: 'failed' }), 'a')
assert.equal(dismissIdFor({ id: 'a', status: 'paid' }), null)       // a bought list is never touched
assert.equal(dismissIdFor({ id: 'a', status: 'paying' }), null)     // card page open: not a close

// what the server says back
assert.equal(isDismissed({ id: 'a', status: 'quoted', dismissed: true }), true)
assert.equal(isDismissed({ id: 'a', status: 'quoted', dismissed: false }), false)
assert.equal(isDismissed({ id: 'a', status: 'quoted' }), false)      // older server: no field
assert.equal(isDismissed({ id: 'a', status: 'paid', dismissed: true }), false)
assert.equal(isDismissed(null), false)

// one POST, keepalive so it is still sent while the page is being left
const calls: [string, RequestInit][] = []
sendDismiss(async (u, i) => { calls.push([u, i]) }, 'https://api', 'a b')
assert.equal(calls.length, 1)
assert.equal(calls[0][0], 'https://api' + dismissPath('a b'))
assert.equal(calls[0][0], 'https://api/api/mailings/a%20b/dismiss')
assert.equal(calls[0][1].method, 'POST')
assert.equal(calls[0][1].keepalive, true)
// a failing server or a throwing fetch never escapes
sendDismiss(() => Promise.reject(new Error('404')), 'https://api', 'b')
sendDismiss(() => { throw new Error('boom') }, 'https://api', 'c')

// closed in this page: a stale ?mailing= cannot bring it back; asking again clears it
assert.equal(wasClosed('a b'), true)
assert.equal(wasClosed('zzz'), false)
assert.equal(wasClosed(null), false)
forgetClosed('a b'); assert.equal(wasClosed('a b'), false)
markClosed('q'); assert.equal(wasClosed('q'), true)

// every close path in the panel goes through it
const src = readFileSync(new URL('../components/map/MailingsPanel.tsx', import.meta.url), 'utf8')
const has = (s: string) => assert.ok(src.includes(s), 'MailingsPanel.tsx is missing: ' + s)
has("const backToEdit = () => { dismissCurrent();")                  // Cancel / Close on every quote sheet
has("const closePanel = () => { dismissCurrent(); onClose() }")      // the panel's own Close
has('<PopupCancel onClick={closePanel} label="Close" />')
has("window.addEventListener('pagehide', leave)")                    // leaving the page
has("const leave = () => dismissCurrent()")                          // pagehide dismisses in EVERY case, bfcache too
assert.ok(!src.includes('if (!e.persisted) dismissCurrent()'))
has("window.addEventListener('pageshow', back)")                     // restored from the back-forward cache: closed and reset
has("clearUrl(); setOrder(null); setPay(null); setErr(''); onCloseRef.current()")
has("if (leavingToPayRef.current) { leavingToPayRef.current = false; return }")   // back from the card page is not a close
has("    clearUrl()\n    poll(resumeOrderId, 0, !paid)")                // ?mailing= dropped as soon as it opens the quote
has("window.removeEventListener('pageshow', back); dismissCurrent() }")   // panel unmounted (top-bar button, other tab)
has('data-testid="mailings-backdrop"')                               // tap outside
has("backToEdit() }}")
has("if (isDismissed(o)) { clearUrl(); setOrder(null); onCloseRef.current(); return }")   // reopened from a link / other device
has("if (wasClosed(resumeOrderId)) { clearUrl(); return }")
has("leavingToPayRef.current = true; window.location.href = o.checkout_url")   // going to pay is not a close
has("if (leavingToPayRef.current) return")
has("sendDismiss(fetchWithAuth, API_URL, id)\n    clearUrl()")        // and the address bar is cleaned
// the card form's Cancel goes back to the price, it is not a close
const cancelPay = src.split('const cancelPay = ')[1].split('// "Yes, I downloaded it"')[0]
assert.ok(cancelPay.includes("status: 'quoted'") && !cancelPay.includes('dismiss'))
await new Promise((r) => setTimeout(r, 10))
console.log('PASS mailings dismiss')
