/** Run with: node src/lib/reportBatch.test.mts */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildBatchJobs, needsGround, runBatch, countLabel, SEND_AT_ONCE, WATCH_AT_ONCE, type BatchJob } from './reportBatch.ts'

const KINDS = ['ground_goat', 'soil_map', 'aerial', 'elevation_3d']
const GROUNDS = [{ id: 'a', name: 'North 80' }, { id: 'b', name: 'Home' }, { id: 'c', name: 'Creek' }]
const S = (...x: string[]) => new Set(x)
let passed = 0
async function test(name: string, fn: () => void | Promise<void>) { await fn(); passed++; console.log('PASS ', name) }

await test('project: every ticked report for every ticked ground, aerial once', () => {
  const jobs = buildBatchJobs({ isProject: true, kindsInOrder: KINDS, pickedKinds: S(...KINDS), grounds: GROUNDS, pickedGroundIds: S('a', 'c') })
  assert.deepEqual(jobs.map((j) => `${j.kind}:${j.groundId}`), [
    'ground_goat:a', 'ground_goat:c', 'soil_map:a', 'soil_map:c', 'aerial:null', 'elevation_3d:a', 'elevation_3d:c'])
  assert.equal(jobs[0].groundName, 'North 80')
})
await test('project: aerial alone needs no ground and is one job', () => {
  assert.equal(needsGround(true, S('aerial')), false)
  assert.equal(buildBatchJobs({ isProject: true, kindsInOrder: KINDS, pickedKinds: S('aerial'), grounds: GROUNDS, pickedGroundIds: S() }).length, 1)
})
await test('project: ground reports with no ground ticked make no jobs and need ground', () => {
  assert.equal(needsGround(true, S('soil_map', 'aerial')), true)
  assert.deepEqual(buildBatchJobs({ isProject: true, kindsInOrder: KINDS, pickedKinds: S('soil_map'), grounds: GROUNDS, pickedGroundIds: S() }), [])
})
await test('parcel / tract / one farm: one job per ticked report', () => {
  const jobs = buildBatchJobs({ isProject: false, kindsInOrder: ['tract', ...KINDS], pickedKinds: S('tract', 'soil_map'), grounds: [], pickedGroundIds: S() })
  assert.deepEqual(jobs.map((j) => j.kind), ['tract', 'soil_map'])
  assert.equal(needsGround(false, S('soil_map')), false)
})
await test('nothing ticked = nothing to send', () => {
  assert.deepEqual(buildBatchJobs({ isProject: true, kindsInOrder: KINDS, pickedKinds: S(), grounds: GROUNDS, pickedGroundIds: S('a') }), [])
})
const jobsN = (n: number): BatchJob[] => Array.from({ length: n }, (_, i) => ({ kind: 'soil_map', groundId: `g${i}`, groundName: `G${i}` }))
const tick = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

await test('countLabel', () => { assert.equal(countLabel(1), '1 report'); assert.equal(countLabel(12), '12 reports') })
// ── Owner 12/30: the server takes every report. All are asked for at once;
// none waits in the page for another to be built.
await test('all 6 Map It reports (and a 7th to 40th) are asked for before any is built', async () => {
  const asked: string[] = []; let build!: () => void
  const built = new Promise<void>((r) => { build = r })
  const run = runBatch(jobsN(40), async (j) => { asked.push(j.groundId!); return async () => { await built } })
  await tick(20)
  assert.equal(asked.length, 40)
  build()
  const r = await run
  assert.equal(r.done, 40); assert.equal(r.failed.length, 0)
})
await test('Email: done as soon as the server has them; at most SEND_AT_ONCE on the wire; each sent once', async () => {
  let live = 0, peak = 0, sends = 0; const seen: number[] = []
  const r = await runBatch(jobsN(10), async () => { sends++; live++; peak = Math.max(peak, live); await tick(5); live-- }, { onProgress: (f) => seen.push(f) })
  assert.equal(peak, SEND_AT_ONCE); assert.equal(sends, 10); assert.equal(r.done, 10)
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
})
await test('the state of at most WATCH_AT_ONCE unbuilt reports is checked at once, first asked first', async () => {
  let live = 0, peak = 0; const order: string[] = []
  const r = await runBatch(jobsN(12), async (j) => async () => {
    order.push(j.groundId!); live++; peak = Math.max(peak, live); await tick(3); live--
    return async () => { await tick(20) }
  })
  assert.equal(peak, WATCH_AT_ONCE); assert.equal(r.done, 12)
  assert.deepEqual(order, jobsN(12).map((j) => j.groundId))
})
await test('downloads run on their own: a slow download never holds the next report', async () => {
  const log: string[] = []
  await runBatch(jobsN(8), async (j) => async () => {
    log.push(`built:${j.groundId}`)
    return async () => { await tick(30); log.push(`dl:${j.groundId}`) }
  })
  assert.equal(log.findIndex((x) => x.startsWith('dl:')), 8)
})
await test('a report that is refused or fails to build is recorded and the rest go on', async () => {
  const seen: number[] = []
  const r = await runBatch(jobsN(4), async (j) => {
    if (j.groundId === 'g1') throw new Error('Reports are part of Premium.')
    return async () => { if (j.groundId === 'g2') throw new Error('No boundary.') }
  }, { onProgress: (f) => seen.push(f) })
  assert.equal(r.done, 2); assert.deepEqual(r.failed.map((f) => f.job.groundId).sort(), ['g1', 'g2'])
  assert.deepEqual(seen, [1, 2, 3, 4])
  assert.deepEqual(await runBatch([], async () => {}), { done: 0, failed: [] })
})
await test('(4) the one file keeps list order when downloads finish out of order', async () => {
  const jobs = jobsN(5); const parts: (string | null)[] = jobs.map(() => null); const finishOrder: number[] = []
  const delay = [40, 5, 25, 1, 15]
  await runBatch(jobs, async (j) => async () => {
    const i = jobs.indexOf(j)
    return async () => { await tick(delay[i]); parts[i] = `pdf-${i}`; finishOrder.push(i) }
  })
  assert.notDeepEqual(finishOrder, [0, 1, 2, 3, 4])
  assert.deepEqual(parts, ['pdf-0', 'pdf-1', 'pdf-2', 'pdf-3', 'pdf-4'])
})
await test('(5) a failed download is tried again on its own; a lasting failure says what did not finish, never "try again"', async () => {
  const waits: number[] = []; let flaky = 0
  const r = await runBatch(jobsN(2), async (j) => async () => async () => {
    if (j.groundId === 'g0' && flaky++ < 2) throw new Error('That report could not be downloaded (502).')
    if (j.groundId === 'g1') throw new Error('That report could not be downloaded (500).')
  }, { sleep: async (ms) => { waits.push(ms) } })
  assert.equal(flaky, 3, 'g0 failed twice, then came down')
  assert.equal(r.done, 1); assert.equal(r.failed.length, 1); assert.equal(r.failed[0].job.groundId, 'g1')
  assert.deepEqual(waits.sort((a, b) => a - b), [2000, 2000, 4000, 4000, 6000], 'g0: 2 s, 4 s; g1: 2 s, 4 s, 6 s then stops')
  assert.doesNotMatch(r.failed[0].error, /try (that |it )?again|retry/i)
})
await test('(5b) no report message tells the person to try again', () => {
  for (const f of ['./reportBundle.ts', './configurableMapping.ts', './reportBatch.ts', '../components/reports/ReportsPanel.tsx', '../components/ReportJobsIndicator.tsx', './reportWait.ts', './reportSend.ts']) {
    const text = readFileSync(new URL(f, import.meta.url), 'utf8')
    // Only quoted strings count (comments may say "asks again").
    const strings = text.match(/(['`])(?:(?!\1)[^\\\n]|\\.)*\1/g) || []
    for (const s of strings) assert.doesNotMatch(s, /try (that |it )?again|please retry/i, `${f}: ${s}`)
  }
})
await test('review 12/26: a PDF download is asked once underneath, 4 tries in all, stall-guarded', async () => {
  const fwa = readFileSync(new URL('./fetchWithAuth.ts', import.meta.url), 'utf8')
  // Asked once underneath (no stacked re-asks); first byte + stall guard from
  // lib/downloadStream (its own test proves the timing).
  const dl = fwa.slice(fwa.indexOf('export async function fetchDownloadWithAuth'))
  assert.match(dl, /fetchWithStallGuard\(\s*\(signal\) => fetchWithAuth\(url, \{ signal \}, firstByteMs, false\), \{ firstByteMs, idleMs \}\)/)
  assert.match(fwa, /if \(!retry \|\| !isIdempotent\(init\.method\)\)/)
  // Every report PDF download goes through it.
  for (const [f, n] of [['./configurableMapping.ts', 1], ['./reportBundle.ts', 1], ['../components/ReportJobsIndicator.tsx', 1]] as const) {  // 12/28: the Download button reuses the automatic download (one call)
    const t = readFileSync(new URL(f, import.meta.url), 'utf8')
    assert.equal((t.match(/fetchDownloadWithAuth\(`\$\{API_URL\}\/api\/(?:mapping\/reports|reports\/jobs)\/\$\{[^}]+\}\/download`/g) || []).length, n, f)
    assert.ok(!/fetchWithAuth\(`\$\{API_URL\}\/api\/(?:mapping\/reports|reports\/jobs)\/\$\{[^}]+\}\/download`/.test(t), `${f}: no plain download call left`)
  }
  // The batch: 4 tries in all, waits 2 s, 4 s, 6 s, then "did not finish".
  let tries = 0; const waits: number[] = []
  const r = await runBatch(jobsN(1), async () => async () => async () => { tries++; throw new Error('aborted') },
    { sleep: async (ms) => { waits.push(ms) } })
  assert.equal(tries, 4); assert.equal(r.failed.length, 1)
  assert.deepEqual(waits, [2000, 4000, 6000])
})
console.log(`\n${passed} passed`)
