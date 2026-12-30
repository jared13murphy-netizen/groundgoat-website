// Things finish on their own; nobody is asked to try again (owner 12/28).
// Run: node src/lib/keepTrying.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as K from './keepTrying.ts'
import { NO_ANSWER_ERROR_MESSAGE, PAYMENT_ERROR_MESSAGE, paymentErrorText, CustomerMessage } from './paymentError.ts'
import { parseApiError } from './parseApiError.ts'

const dropped = () => new TypeError('Failed to fetch')
const res = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status })
const waits: number[] = []
const deps = { online: () => true, wait: async (ms: number) => { waits.push(ms) } }

// A dropped, busy, restarting or cut-off answer is asked again until a real one.
{
  const answers = [dropped, () => res(503), () => res(429), () => new Response('{"half', { status: 200 }), () => res(200, { ok: 1 })]
  const told: number[] = []
  let n = 0
  const out = await K.keepTrying(async () => {
    const a = answers[n++]()
    if (a instanceof Error) throw a
    return K.readOrAskAgain(a)
  }, { deps, onWaiting: (t) => told.push(t) })
  assert.deepEqual(out.body, { ok: 1 })
  assert.deepEqual(waits, [2000, 4000, 8000, 15000])
  assert.deepEqual(told, [1, 2, 3, 4])
}
// A refusal is an answer: returned at once, never sent again.
for (const s of [400, 401, 402, 403, 404, 409, 422]) {
  let n = 0
  const out = await K.keepTrying(async () => { n++; return K.askAgainIfBusy(res(s)) }, { deps })
  assert.equal(out.status, s); assert.equal(n, 1)
}
// A program error is not a connection problem.
await assert.rejects(K.keepTrying(async () => { throw new TypeError("Cannot read properties of undefined") }, { deps }), /Cannot read/)
// Bounded when asked to be; stops when the page is gone, even mid-request.
{
  let n = 0
  await assert.rejects(K.keepTrying(async () => { n++; throw dropped() }, { deps, maxTries: 4 }), /Failed to fetch/)
  assert.equal(n, 4)
  let here = true, m = 0
  await assert.rejects(K.keepTrying(async () => { m++; here = false; return 1 }, { deps, alive: () => here }), K.isStopped as any)
  assert.equal(m, 1)
}
// sendOnce: waits while offline, sends exactly once, never repeats a lost answer.
{
  let up = 0, sent = 0, told = 0
  const d = { online: () => up >= 2, wait: async () => { up++ } }
  await assert.rejects(K.sendOnce(async () => { sent++; throw dropped() }, { deps: d, onWaiting: () => { told++ } }), /Failed to fetch/)
  assert.equal(sent, 1); assert.equal(told, 2)
  let here = true, sent2 = 0
  await assert.rejects(K.sendOnce(async () => { sent2++ }, { deps: { online: () => false, wait: async () => { here = false } }, alive: () => here }), K.isStopped as any)
  assert.equal(sent2, 0, 'left the page while offline: never sent')
}
// Payment words: a dropped line is not "our end"; a customer message stays.
assert.equal(paymentErrorText(dropped()), NO_ANSWER_ERROR_MESSAGE)
assert.equal(paymentErrorText(new Error('checkout HTTP 500')), PAYMENT_ERROR_MESSAGE)
assert.equal(paymentErrorText(new CustomerMessage('Your card was declined.')), 'Your card was declined.')

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '').replace(/console\.\w+\(.*$/gm, '')

// The wording rule, on every page of these flows.
const FLOW = ['app/signin/page.tsx', 'app/signup/page.tsx', 'app/verify/page.tsx', 'app/reset-password/page.tsx',
  'app/auth/magic-link/page.tsx', 'app/account/notifications/page.tsx', 'app/account/subscription/page.tsx',
  'app/account/team/page.tsx', 'app/upgrade/page.tsx', 'lib/parseApiError.ts', 'lib/paymentError.ts', 'lib/signinRoute.ts',
  'lib/magicLinkProblem.ts', 'lib/keepTrying.ts', 'lib/apiReach.ts', 'lib/keepReaching.ts']
for (const f of FLOW) {
  const hit = code(read(f)).match(/try again|please try|went wrong on our side|tap to load|['"`>]\s*(failed to|unable to)[^\n]*/i)
  assert.equal(hit, null, `${f}: ${hit?.[0]}`)
}
assert.ok(!/again/i.test(parseApiError({})))

// Opening a payment page: repeated by itself, one key per press, bounded.
{
  const keys: string[] = []
  const go = (answers: (() => Response | Error)[]) => {
    let n = 0
    return K.sendCheckout(async (h) => {
      keys.push(h['Idempotency-Key'])
      const a = answers[Math.min(n++, answers.length - 1)]()
      if (a instanceof Error) throw a
      return a
    }, { deps })
  }
  const ok = await go([dropped, () => new Response('<html>', { status: 503 }), () => res(425, { detail: 'x' }), () => res(200, { checkout_url: 'u' })])
  assert.equal(ok.status, 200)
  assert.equal(keys.length, 4); assert.equal(new Set(keys).size, 1); assert.ok(keys[0].length >= 32)
  keys.length = 0
  // our server's own answer, good or bad, is never sent again
  for (const s of [400, 409, 500, 503]) assert.equal((await go([() => res(s, { detail: 'why' })])).status, s)
  assert.equal(keys.length, 4); assert.equal(new Set(keys).size, 4, 'a new press is a new key')
  keys.length = 0
  await assert.rejects(go([dropped]), /Failed to fetch/)
  assert.equal((await go([() => res(502)])).status, 502)
  assert.equal(keys.length, 2 * K.CHECKOUT_TRIES)
}
// A one-time link: one id for the page load, repeats marked.
assert.deepEqual(Object.keys(K.linkHeaders(0)), ['X-GG-Request'])
assert.deepEqual(K.linkHeaders(1), { ...K.linkHeaders(0), 'X-GG-Repeat': '1' })
for (const f of ['app/verify/page.tsx', 'app/auth/magic-link/page.tsx']) assert.ok(read(f).includes('headers: linkHeaders(tries)'), f)

// Payment pages go through sendCheckout with its key; other charges, which
// have no key, through sendOnce, never keepTrying.
const KEYED = ['subscriptions/checkout`', 'auth/firm-checkout`']
const ONCE = ['subscriptions/add-state', 'subscriptions/remove-state',
  'subscriptions/upgrade-plan', 'subscriptions/reactivate', 'firms/renew-checkout', 'firms/invite`', 'firms/upgrade-seats']
for (const f of ['app/signup/page.tsx', 'app/upgrade/page.tsx', 'app/account/subscription/page.tsx', 'app/account/team/page.tsx']) {
  for (const l of read(f).split('\n')) {
    if (/etch(WithAuth)?\(`/.test(l) && KEYED.some((p) => l.includes(`/api/${p}`))) assert.ok(l.includes('sendCheckout((once) =>'), `${f}: ${l.trim()}`)
    if (/etch(WithAuth)?\(`/.test(l) && ONCE.some((p) => l.includes(`/api/${p}`))) assert.ok(l.includes('sendOnce(() =>'), `${f}: ${l.trim()}`)
  }
}
for (const f of ['app/signup/page.tsx', 'app/upgrade/page.tsx', 'app/account/subscription/page.tsx']) {
  const s = read(f)
  assert.equal(s.split('sendCheckout((once)').length, s.split('...once').length, `${f}: every payment page sends its key`)
}
console.log('keepTrying ok')
