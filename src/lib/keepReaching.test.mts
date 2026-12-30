// Run: node src/lib/keepReaching.test.mts
// Sign-in, codes and password resets finish on their own.
import assert from 'node:assert/strict'
import { startReaching, MAX_SERVER_ERRORS, MAYBE_BLOCKED } from './keepReaching.ts'
import { isStopped, STILL_CONNECTING, WAITING_FOR_CONNECTION } from './keepTrying.ts'

type Plan = (n: number) => Response | Error
const res = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status })
const lost = () => new TypeError('Failed to fetch')

function rig(plan: Plan, o: { method?: string; online?: () => boolean; wait?: () => Promise<void> } = {}) {
  const sent: (string | null)[] = []; const keys: (string | null)[] = []; const logged: string[] = []; const lines: string[] = []
  const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, removeItem: (k: string) => { m.delete(k) } } }
  const local = { ...store(), setItem: (_k: string, v: string) => { logged.push(v) } }
  const deps = {
    fetch: async (url: string, init: RequestInit) => {
      if (url.includes('signup-events')) return res(200)
      sent.push(new Headers(init.headers).get('X-GG-Repeat'))
      keys.push(new Headers(init.headers).get('X-GG-Request'))
      const r = plan(sent.length)
      if (r instanceof Error) throw r
      return r
    },
    sleep: async () => {}, session: store(), local, siteOrigin: 'https://www.example',
    online: o.online ?? (() => true), wait: o.wait ?? (async () => {}),
  }
  const info: { repeated?: boolean } = {}
  const job = startReaching('https://api.example', '/api/auth/login', o.method ? { method: o.method } : { method: 'POST', body: '{}' },
    { action: 'login', info, deps, onWaiting: (l) => { lines.push(l) } })
  return { ...job, sent, keys, lines, info, logged }
}

{ // answered at once: one send, not a repeat, no line
  const r = rig(() => res(200, { a: 1 }))
  assert.deepEqual(await (await r.answer).json(), { a: 1 })
  assert.deepEqual([r.sent, r.lines, !!r.info.repeated], [[null], [], false])
}
{ // offline however long: says so, then finishes once the connection is back
  let up = false; let waits = 0
  const r = rig(() => (up ? res(200) : lost()), { online: () => up, wait: async () => { if (++waits === 30) up = true } })
  assert.equal((await r.answer).status, 200)
  assert.deepEqual([...new Set(r.lines)], [WAITING_FOR_CONNECTION])
  assert.equal(waits, 30)
  assert.ok(r.sent.slice(1).every((x) => x === '1'), 'every repeat is marked')
  assert.equal(!!r.info.repeated, false, 'nothing left the device before, so nothing was done before')
  assert.equal(r.logged.length, 1, 'one log row, not one per round')
}
{ // the server is restarting: waited out, never an error
  const r = rig((n) => (n <= 80 ? res(503) : res(200)))
  assert.equal((await r.answer).status, 200)
  assert.deepEqual([...new Set(r.lines)], [STILL_CONNECTING])
  assert.equal(r.info.repeated, true)
}
{ // a network that blocks both routes: still waits, and after a while says how to get help
  const r = rig((n) => (n <= 20 ? lost() : res(200)))
  await r.answer
  assert.deepEqual(r.lines, [STILL_CONNECTING, STILL_CONNECTING, MAYBE_BLOCKED, MAYBE_BLOCKED, MAYBE_BLOCKED])
}
{ // our server's own 500: a few times, then it is the answer
  const r = rig(() => res(500))
  assert.equal((await r.answer).status, 500)
  assert.equal(r.sent.length, MAX_SERVER_ERRORS)
}
for (const status of [400, 401, 403, 429]) { // a real answer is final
  const r = rig(() => res(status))
  assert.equal((await r.answer).status, status)
  assert.equal(r.sent.length, 1)
}
{ // changed what they typed, or left: over at once, and nothing is sent later
  let go: () => void = () => {}
  const r = rig(() => lost(), { wait: () => new Promise((d) => { go = d }) })
  while (!r.lines.length) await new Promise((d) => setImmediate(d))
  r.stop()
  await assert.rejects(r.answer, isStopped as any)
  const n = r.sent.length
  go(); await new Promise((d) => setImmediate(d))
  assert.equal(r.sent.length, n)
}
{ // one key per press, from the very first send, on both routes and every round
  const a = rig((n) => (n <= 9 ? lost() : res(200))); await a.answer
  const b = rig(() => res(200)); await b.answer
  assert.equal(a.keys.length, 10)
  assert.deepEqual([new Set(a.keys).size, new Set(b.keys).size], [1, 1])
  const [pageA, nA] = a.keys[0]!.split('.'); const [pageB, nB] = b.keys[0]!.split('.')
  assert.match(a.keys[0]!, /^[A-Za-z0-9_-]{16,64}\.[0-9]{1,9}$/) // what the server reads (request_repeat.press)
  assert.equal(pageA, pageB)
  assert.ok(Number(nB) > Number(nA), 'a later press has a higher number')
  const g = rig(() => res(200), { method: 'GET' }); await g.answer
  assert.deepEqual(g.keys, [null])
}
console.log('keepReaching: all passed')
