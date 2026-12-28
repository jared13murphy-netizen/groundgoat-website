// Run: node src/lib/goatSearchRetry.test.mts
// Goat Search and its map load recover on their own (owner 12/28): bounded
// re-sends with the same search, never "try again" / "snag".
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  runGoatSearchWithRetry, goatSearchRetryDelay, goatSearchTimeoutMs, readWithRetry,
  GOAT_SEARCH_MAX_ATTEMPTS, GOAT_SEARCH_NO_ANSWER_TEXT, GOAT_SEARCH_OFFLINE_TEXT, GOAT_SEARCH_MAP_LOAD_TEXT,
  GOAT_SEARCH_FIRST_TIMEOUT_MS, GOAT_SEARCH_RETRY_TIMEOUT_MS, GOAT_SEARCH_RETRY_BUDGET_MS,
} from './goatSearchRetry.ts'

const noSleep = async () => {}
const http = (status: number) => Object.assign(new Error(`HTTP ${status}`), { httpStatus: status })
const netErr = () => new TypeError('Failed to fetch')

// A network drop, then an answer: one silent re-send, same search.
{
  const sent: Array<[number, number]> = []
  const out = await runGoatSearchWithRetry({
    send: async (n, t) => { sent.push([n, t]); if (n === 1) throw netErr(); return 'answer' },
    stopped: () => false, sleep: noSleep,
  })
  assert.deepEqual(out, { kind: 'answer', value: 'answer', attempts: 2 })
  assert.deepEqual(sent, [[1, GOAT_SEARCH_FIRST_TIMEOUT_MS], [2, GOAT_SEARCH_RETRY_TIMEOUT_MS]])
}

// 502 / 503 / 504 are re-sent; bounded at GOAT_SEARCH_MAX_ATTEMPTS sends in all.
for (const status of [500, 502, 503, 504]) {
  let n = 0
  const out = await runGoatSearchWithRetry({ send: async () => { n++; throw http(status) }, stopped: () => false, sleep: noSleep })
  assert.equal(out.kind, 'failed')
  assert.equal(n, GOAT_SEARCH_MAX_ATTEMPTS)
  assert.equal(GOAT_SEARCH_MAX_ATTEMPTS, 3)
}

// A 4xx is a real answer: never re-sent (403 plan gate, 422, 429 too many).
for (const status of [400, 401, 403, 422, 429]) {
  let n = 0
  const out = await runGoatSearchWithRetry({ send: async () => { n++; throw http(status) }, stopped: () => false, sleep: noSleep })
  assert.equal(out.kind, 'failed'); assert.equal(n, 1)
}

// Stop: never sent again (during the send, or during the wait).
{
  let n = 0; let stopped = false
  const out = await runGoatSearchWithRetry({ send: async () => { n++; stopped = true; throw netErr() }, stopped: () => stopped, sleep: noSleep })
  assert.deepEqual([out.kind, n], ['stopped', 1])
  let m = 0; let stop2 = false
  const out2 = await runGoatSearchWithRetry({ send: async () => { m++; throw netErr() }, stopped: () => stop2, sleep: async () => { stop2 = true } })
  assert.deepEqual([out2.kind, m], ['stopped', 1])
}

// Offline: no re-send burned, and the outcome says so.
{
  let n = 0
  const out = await runGoatSearchWithRetry({ send: async () => { n++; throw netErr() }, stopped: () => false, offline: () => true, sleep: noSleep })
  assert.equal(n, 1); assert.equal(out.kind, 'failed'); assert.equal((out as any).offline, true)
}

// Time budget: a slow first failure (30 s timeout) gets one more send, not two.
{
  let clock = 0; let n = 0
  const out = await runGoatSearchWithRetry({
    send: async (k, t) => { n++; clock += t; throw Object.assign(new Error('aborted'), { name: 'AbortError' }) },
    stopped: () => false, sleep: async (ms) => { clock += ms }, now: () => clock,
  })
  assert.equal(out.kind, 'failed'); assert.equal(n, 2)
  assert.ok(clock < 50_000, `worst case ${clock} ms`)
}
assert.equal(goatSearchRetryDelay({ attemptsDone: 1, elapsedMs: GOAT_SEARCH_RETRY_BUDGET_MS }), null)
assert.equal(goatSearchRetryDelay({ attemptsDone: 1, elapsedMs: 0 }), 700)
assert.equal(goatSearchRetryDelay({ attemptsDone: 2, elapsedMs: 0 }), 2000)
assert.equal(goatSearchRetryDelay({ attemptsDone: 3, elapsedMs: 0 }), null)
assert.equal(goatSearchTimeoutMs(1), 30_000); assert.equal(goatSearchTimeoutMs(2), 15_000)

// The map's results load: read-only GET, re-sent on network / 5xx, bounded,
// never after a cancel.
{
  let n = 0
  const r = await readWithRetry(async () => { n++; if (n < 3) throw netErr(); return new Response('{}', { status: 200 }) }, undefined, noSleep)
  assert.deepEqual([r.status, n], [200, 3])
  let m = 0
  const r2 = await readWithRetry(async () => { m++; return new Response('', { status: 503 }) }, undefined, noSleep)
  assert.deepEqual([r2.status, m], [503, 3])
  let k = 0
  const r3 = await readWithRetry(async () => { k++; return new Response('', { status: 404 }) }, undefined, noSleep)
  assert.deepEqual([r3.status, k], [404, 1])
  let a = 0
  await assert.rejects(readWithRetry(async () => { a++; throw Object.assign(new Error('x'), { name: 'AbortError' }) }, undefined, noSleep))
  assert.equal(a, 1)
  const ac = new AbortController(); let b = 0
  await assert.rejects(readWithRetry(async () => { b++; throw netErr() }, ac.signal, async () => { ac.abort() }))
  assert.equal(b, 1)
}

// Wording: no "try again", "snag", or blame — in the helper and on screen.
for (const s of [GOAT_SEARCH_NO_ANSWER_TEXT, GOAT_SEARCH_OFFLINE_TEXT, GOAT_SEARCH_MAP_LOAD_TEXT]) {
  assert.equal(/try (it |that )?again|snag|in a moment|retry/i.test(s), false, s)
}
const panel = readFileSync(new URL('../components/portal/MapChatPanel.tsx', import.meta.url), 'utf8')
const map = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
assert.equal(/hit a snag/i.test(panel), false)
assert.equal(map.includes("couldn\\'t load results — try again"), false)
assert.ok(panel.includes('runGoatSearchWithRetry('))
assert.ok(map.includes('readWithRetry('))
// Every re-send is the same search (same search_id): the body is built once per submit.
assert.ok(panel.includes("chatFilterBody(text, searchId, 'web')"))

console.log('goat search retry tests passed')
