/** Run with: node src/lib/reportBatch.test.mts */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildBatchJobs, needsGround, runBatch, isBusyError, countLabel, REPORT_SLOTS, type BatchJob } from './reportBatch.ts'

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
await test('runBatch: never more than the limit at once, all finish, progress counts up', async () => {
  const jobs = buildBatchJobs({ isProject: true, kindsInOrder: KINDS, pickedKinds: S(...KINDS), grounds: GROUNDS, pickedGroundIds: S('a', 'b', 'c') })
  assert.equal(jobs.length, 10)
  let live = 0, peak = 0; const seen: number[] = []
  const r = await runBatch(jobs, async () => { live++; peak = Math.max(peak, live); await new Promise((x) => setTimeout(x, 5)); live-- },
    { concurrency: 3, onProgress: (f) => seen.push(f) })
  assert.equal(peak, 3); assert.equal(r.done, 10); assert.equal(r.failed.length, 0)
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
})
await test('runBatch: "too many building" waits and tries again; a real error is recorded and the rest go on', async () => {
  const jobs = [{ kind: 'soil_map', groundId: 'a', groundName: 'A' }, { kind: 'soil_map', groundId: 'b', groundName: 'B' }, { kind: 'soil_map', groundId: 'c', groundName: 'C' }]
  const tries: Record<string, number> = {}; let slept = 0
  const r = await runBatch(jobs, async (j) => {
    tries[j.groundId!] = (tries[j.groundId!] || 0) + 1
    if (j.groundId === 'a' && tries.a < 3) throw new Error('You already have 4 reports building. Wait for one to finish before starting another.')
    if (j.groundId === 'b') throw new Error('The report failed to build.')
  }, { concurrency: 1, waitMs: 1, sleep: async () => { slept++ } })
  assert.equal(tries.a, 3); assert.equal(slept, 2)
  assert.equal(r.done, 2); assert.equal(r.failed.length, 1); assert.equal(r.failed[0].job.groundId, 'b')
})
await test('runBatch: gives up waiting after maxWaits', async () => {
  const r = await runBatch([{ kind: 'x', groundId: null, groundName: null }], async () => { throw Object.assign(new Error('busy'), { status: 429 }) },
    { maxWaits: 2, sleep: async () => {} })
  assert.equal(r.done, 0); assert.equal(r.failed.length, 1)
})
await test('isBusyError + countLabel', () => {
  assert.equal(isBusyError(new Error('Too many reports in progress — wait for one to finish')), true)
  assert.equal(isBusyError(new Error('That report went missing.')), false)
  assert.equal(countLabel(1), '1 report'); assert.equal(countLabel(12), '12 reports')
})
// ── Owner 12/26: 5 reports took 3 minutes. A slot is freed when the report is
// BUILT; its download runs on its own. Fake server below: `build` resolves
// when the report is built, the tail is the download.
const jobsN = (n: number): BatchJob[] => Array.from({ length: n }, (_, i) => ({ kind: 'soil_map', groundId: `g${i}`, groundName: `G${i}` }))
const tick = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

await test('slots = 5 (owner 12/26: the server allows 5 queued-or-building per person)', () => {
  assert.equal(REPORT_SLOTS, 5)
})
await test('(1) 5 reports, instant builds, slow downloads: all 5 asked for before any download completes', async () => {
  const log: string[] = []
  const r = await runBatch(jobsN(5), async (j) => {
    log.push(`req:${j.groundId}`)
    return async () => { await tick(30); log.push(`dl:${j.groundId}`) }
  }, { concurrency: REPORT_SLOTS })
  const firstDl = log.findIndex((x) => x.startsWith('dl:'))
  assert.equal(log.slice(0, firstDl).filter((x) => x.startsWith('req:')).length, 5)
  assert.equal(r.done, 5); assert.equal(r.failed.length, 0)
})
await test('(1b) 8 reports with 5 slots: a built report frees its slot before its download ends', async () => {
  const log: string[] = []
  await runBatch(jobsN(8), async (j) => {
    log.push(`req:${j.groundId}`)
    return async () => { await tick(30); log.push(`dl:${j.groundId}`) }
  }, { concurrency: REPORT_SLOTS })
  const firstDl = log.findIndex((x) => x.startsWith('dl:'))
  assert.equal(log.slice(0, firstDl).filter((x) => x.startsWith('req:')).length, 8)
})
await test('(2) never more than 5 asked-for-and-not-built at once (12 reports, uneven build times)', async () => {
  let unbuilt = 0, peak = 0
  const r = await runBatch(jobsN(12), async (j) => {
    unbuilt++; peak = Math.max(peak, unbuilt)
    await tick(2 + (Number(j.groundId!.slice(1)) * 7) % 11)
    unbuilt--
    return async () => { await tick(20) }
  }, { concurrency: REPORT_SLOTS })
  assert.equal(peak, 5); assert.equal(r.done, 12)
})
await test('(3) a 6th report turned away (429) is held and asked again silently; the batch completes', async () => {
  let unbuilt = 0; const tries: Record<string, number> = {}; const texts: string[] = []
  // Fake server: 5 queued-or-building per person, builds take 10 ms.
  const r = await runBatch(jobsN(6), async (j) => {
    tries[j.groundId!] = (tries[j.groundId!] || 0) + 1
    if (unbuilt >= 5) throw Object.assign(new Error('You already have 5 reports building. Wait for one to finish before starting another.'), { status: 429 })
    unbuilt++; await tick(10); unbuilt--
    return async () => {}
  }, { concurrency: 6, waitMs: 2, onProgress: (f, t, failed) => texts.push(`${f}/${t}/${failed}`) })
  assert.equal(r.done, 6); assert.equal(r.failed.length, 0)
  assert.ok(tries.g5 >= 2, 'the 6th was turned away at least once and asked again')
  assert.ok(texts.every((x) => x.endsWith('/0')), 'the hold never counts as a failure')
})
await test('(3b) default hold wait is 2 s', async () => {
  const waits: number[] = []; let n = 0
  await runBatch(jobsN(1), async () => { if (n++ < 2) throw Object.assign(new Error('busy'), { status: 429 }) },
    { sleep: async (ms) => { waits.push(ms) } })
  assert.deepEqual(waits, [2000, 2000])
})
await test('(4) the one file keeps list order when downloads finish out of order', async () => {
  const jobs = jobsN(5); const parts: (string | null)[] = jobs.map(() => null); const finishOrder: number[] = []
  const delay = [40, 5, 25, 1, 15]
  await runBatch(jobs, async (j) => {
    const i = jobs.indexOf(j)
    return async () => { await tick(delay[i]); parts[i] = `pdf-${i}`; finishOrder.push(i) }
  }, { concurrency: REPORT_SLOTS })
  assert.notDeepEqual(finishOrder, [0, 1, 2, 3, 4])
  assert.deepEqual(parts, ['pdf-0', 'pdf-1', 'pdf-2', 'pdf-3', 'pdf-4'])
})
await test('(5) a failed download is tried again on its own; a lasting failure says what did not finish, never "try again"', async () => {
  const waits: number[] = []; let flaky = 0
  const r = await runBatch(jobsN(2), async (j) => async () => {
    if (j.groundId === 'g0' && flaky++ < 2) throw new Error('That report could not be downloaded (502).')
    if (j.groundId === 'g1') throw new Error('That report could not be downloaded (500).')
  }, { sleep: async (ms) => { waits.push(ms) } })
  assert.equal(flaky, 3, 'g0 failed twice, then came down')
  assert.equal(r.done, 1); assert.equal(r.failed.length, 1); assert.equal(r.failed[0].job.groundId, 'g1')
  assert.deepEqual(waits.sort((a, b) => a - b), [2000, 2000, 4000, 4000, 6000], 'g0: 2 s, 4 s; g1: 2 s, 4 s, 6 s then stops')
  assert.doesNotMatch(r.failed[0].error, /try (that |it )?again|retry/i)
})
await test('(5b) no report message tells the person to try again', () => {
  for (const f of ['./reportBundle.ts', './configurableMapping.ts', './reportBatch.ts', '../components/reports/ReportsPanel.tsx']) {
    const text = readFileSync(new URL(f, import.meta.url), 'utf8')
    // Only quoted strings count (comments may say "asks again").
    const strings = text.match(/(['`])(?:(?!\1)[^\\\n]|\\.)*\1/g) || []
    for (const s of strings) assert.doesNotMatch(s, /try (that |it )?again|please retry/i, `${f}: ${s}`)
  }
})
await test('review 12/26: a PDF download is asked at most 4 times in all and bounded to ~8 min', async () => {
  const fwa = readFileSync(new URL('./fetchWithAuth.ts', import.meta.url), 'utf8')
  // ONE limit over headers AND body, asked once underneath (no stacked re-asks).
  const dl = fwa.slice(fwa.indexOf('export async function fetchDownloadWithAuth'))
  assert.match(dl, /fetchWithAuth\(url, \{ signal: controller\.signal \}, timeoutMs, false\)/)
  assert.match(dl, /return \{ res, body: await read\(res\) \}[\s\S]*finally \{\s*clearTimeout/, 'the timer covers the body too')
  assert.match(fwa, /export const DOWNLOAD_TIMEOUT_MS = 120_000/)
  assert.match(fwa, /if \(!retry \|\| !isIdempotent\(init\.method\)\)/)
  // Every report PDF download goes through it.
  for (const [f, n] of [['./configurableMapping.ts', 1], ['./reportBundle.ts', 1], ['../components/ReportJobsIndicator.tsx', 2]] as const) {
    const t = readFileSync(new URL(f, import.meta.url), 'utf8')
    assert.equal((t.match(/fetchDownloadWithAuth\(`\$\{API_URL\}\/api\/(?:mapping\/reports|reports\/jobs)\/\$\{[^}]+\}\/download`/g) || []).length, n, f)
    assert.ok(!/fetchWithAuth\(`\$\{API_URL\}\/api\/(?:mapping\/reports|reports\/jobs)\/\$\{[^}]+\}\/download`/.test(t), `${f}: no plain download call left`)
  }
  // The batch: 4 tries in all, waits 2+4+6 s → worst case 4 x 120 s + 12 s.
  let tries = 0; const waits: number[] = []
  const r = await runBatch(jobsN(1), async () => async () => { tries++; throw new Error('aborted') },
    { sleep: async (ms) => { waits.push(ms) } })
  assert.equal(tries, 4); assert.equal(r.failed.length, 1)
  const worstSec = (4 * 120_000 + waits.reduce((a, b) => a + b, 0)) / 1000
  assert.ok(worstSec <= 8.5 * 60, `worst case ${worstSec} s`)
})
console.log(`\n${passed} passed`)
