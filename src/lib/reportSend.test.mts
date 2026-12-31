/** Run with: node src/lib/reportSend.test.mts */
// Owner 12/30: a report is asked for once and never lost or made twice. Runs
// the real send code (lib/reportSend, reportJobs, configurableMapping) against
// a small stand-in for fetchWithAuth.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'

const g = globalThis as any
registerHooks({
  resolve(spec, ctx, next) {
    if (/\/(fetchWithAuth|reportGate|reportTracker)$/.test(spec)) {
      return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(
        `const f = (...a) => globalThis.__send(...a)
         export const fetchWithAuth = f; export default f; export const fetchDownloadWithAuth = f
         export const openReportUpgrade = () => {}; export const trackReport = async (r) => { globalThis.__followed.push(r); return r.queue + ':' + r.id }
         export const ensureReportAccess = async () => true`)}` }
    }
    const base = spec.startsWith('@/') ? new URL(`../${spec.slice(2)}`, import.meta.url)
      : spec.startsWith('.') && ctx.parentURL?.startsWith('file:') ? new URL(spec, ctx.parentURL) : null
    if (base && !existsSync(base)) return next(`${base.href}.ts`, ctx)
    return next(base ? base.href : spec, ctx)
  },
})
const realTimeout = globalThis.setTimeout
g.setTimeout = (f: () => void) => realTimeout(f, 0)   // no real waits
g.__followed = []

const { REPORT_SEND_TRIES } = await import('./reportSend.ts')
const { queueReport, mergeParcels } = await import('./configurableMapping.ts')
const { default: reportJobEnqueue } = await import('./reportJobs.ts')

let sends: { url: string; body: any }[] = []
const server = (answers: (number | 'drop' | [number, any])[]) => {
  sends = []
  g.__send = async (url: string, init: any) => {
    const a = answers[Math.min(sends.length, answers.length - 1)]
    sends.push({ url, body: JSON.parse(init.body) })
    if (a === 'drop') throw new TypeError('Failed to fetch')
    const [status, body] = Array.isArray(a) ? a : [a, { id: 'r1', job_id: 'j1', kind: 'soil_map', status: 'queued' }]
    return new Response(JSON.stringify(body), { status })
  }
}
let passed = 0
async function test(name: string, fn: () => Promise<void>) { await fn(); passed++; console.log('PASS ', name) }

await test('accepted = one request, with a key; a new press is a new key', async () => {
  server([200])
  assert.equal((await queueReport({ parcelId: 'p1' }, 'soil_map')).id, 'r1')
  assert.deepEqual([g.__followed[0].queue, g.__followed[0].id, g.__followed[0].delivery], ['mapit', 'r1', 'download'])
  const key = sends[0].body.client_key
  assert.equal(sends.length, 1); assert.match(key, /^[A-Za-z0-9_-]{8,64}$/)
  server([200]); await queueReport({ parcelId: 'p1' }, 'soil_map')
  assert.notEqual(sends[0].body.client_key, key)
})
await test('no answer, a deploy, or an older server still saying 429: the SAME request again', async () => {
  server(['drop', 502, 503, [429, { detail: 'You already have 5 reports building.' }], 500, 200])
  assert.equal((await queueReport({ tractId: 't1' }, 'soil_map', { deliver: 'email' })).id, 'r1')
  assert.equal(sends.length, 6)
  for (const s of sends) assert.deepEqual(s.body, sends[0].body)
})
await test('a real refusal is shown at once, not sent again', async () => {
  server([[403, { detail: 'Not in your plan' }]])
  await assert.rejects(queueReport({ parcelId: 'p1' }, 'soil_map'), (e: any) => e.status === 403 && e.message === 'Not in your plan')
  assert.equal(sends.length, 1)
})
await test('parcel / tract / comp reports: same rule, and the cards follow it from there', async () => {
  server(['drop', 429, 200])
  assert.equal((await reportJobEnqueue('tract', 'email', { tract_id: 't1' })).ok, true)
  assert.equal(sends.length, 3); assert.equal(g.__followed.at(-1).id, 'j1')
  assert.equal(new Set(sends.map((s) => s.body.client_key)).size, 1)
})
await test('a server that never recovers ends, with its last answer', async () => {
  server([503])
  assert.equal((await reportJobEnqueue('tract', 'email', { tract_id: 't1' })).status, 503)
  assert.equal(sends.length, REPORT_SEND_TRIES)
})
await test('Add parcels: our failure is asked again, a bad shape is not', async () => {
  server([500, 'drop', [200, { geometry: {}, acres: 1, pieces: 1 }]])
  assert.equal((await mergeParcels(null, [{}], [])).pieces, 1)
  server([[400, { detail: 'Those parcels could not be combined.' }]])
  await assert.rejects(mergeParcels(null, [{}], []), /could not be combined/)
  assert.equal(sends.length, 1)
  server([[500, { detail: 'That parcel was not added.' }]])
  await assert.rejects(mergeParcels(null, [{}], []), /^Error: That parcel was not added\.$/)
  assert.equal(sends.length, 7)
})
await test('every report request on the website goes through lib/reportSend', async () => {
  const { execSync } = await import('node:child_process')
  const src = new URL('..', import.meta.url).pathname
  const files = execSync(`grep -rlE "api/(reports/jobs|mapping/reports)" ${JSON.stringify(src)} --include=*.ts --include=*.tsx`).toString().trim().split('\n')
  for (const f of files) {
    if (/\.test\.ts$/.test(f)) continue
    const t = readFileSync(f, 'utf8')
    assert.ok(!/api\/(reports\/jobs|mapping\/reports)[`'"],\s*\{\s*method: 'POST'/.test(t), f)
  }
})
console.log(`\n${passed} passed`)
