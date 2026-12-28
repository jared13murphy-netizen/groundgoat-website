// Run: node src/lib/reportWait.test.mts
// Reports are never given up for being slow and never say "try again"
// (owner 12/28: "I never want to ask someone to try to download a report again").
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  reportPollDelayMs, reportStillWaiting, reportErrorText, downloadWithRetry, reportPollStop, reportStopText,
  REPORT_ENDED_TEXT, REPORT_FAST_WAIT_MS, REPORT_MAX_WAIT_MS, REPORT_SLOW_POLL_MS,
  REPORT_TOO_MANY_COMPS_TEXT, REPORT_HANDED_TO_INDICATOR_TEXT,
  reportSendOutcome,
} from './reportWait.ts'

const noSleep = async () => {}

// Past five minutes: the same report is still checked, just less often; up to an hour.
assert.equal(reportPollDelayMs(0, 2500), 2500)
assert.equal(reportPollDelayMs(REPORT_FAST_WAIT_MS + 1, 2500), REPORT_SLOW_POLL_MS)
assert.equal(reportStillWaiting(REPORT_FAST_WAIT_MS + 1), true)
assert.equal(reportStillWaiting(REPORT_MAX_WAIT_MS), false)

// The server's words, unless they ask the customer to do it again or are a program error.
assert.equal(reportErrorText('This report could not be built. Ground Goat has been told and will follow up.'),
  'This report could not be built. Ground Goat has been told and will follow up.')
// The two main-branch report_jobs messages keep their one useful step.
for (const m of [
  'This report took too long to build and was stopped. Please try again, or build it with fewer comparables.',
  'This report could not be built after several tries. Please try again, or build it with fewer comparables.',
]) assert.equal(reportErrorText(m), REPORT_TOO_MANY_COMPS_TEXT)
assert.equal(REPORT_TOO_MANY_COMPS_TEXT, 'This report has too many comparables to build. Build it with fewer comparables.')
for (const bad of [
  'That report could not be downloaded. Build it again.',
  'ValueError: unknown report kind',
  'RuntimeError: the email did not send',
  'That report could not be downloaded (503).',
  'Report is being fetched, try again',
  '', null, undefined,
]) assert.equal(reportErrorText(bad), REPORT_ENDED_TEXT, String(bad))

// Download: no file -> asked again by itself, 3 tries; a 4xx comes back at once with its status.
{
  let n = 0
  assert.deepEqual(await downloadWithRetry(async () => { n++; if (n < 3) throw new TypeError('Failed to fetch'); return { status: 200, value: 'pdf' } }, noSleep), { value: 'pdf' })
  assert.equal(n, 3)
  let m = 0
  assert.deepEqual(await downloadWithRetry(async () => { m++; return { status: 503, value: null } }, noSleep), { value: null, status: 503 })
  assert.equal(m, 3)
  for (const st of [401, 403, 404, 409, 410]) {
    let k = 0
    assert.deepEqual(await downloadWithRetry(async () => { k++; return { status: st, value: null } }, noSleep), { value: null, status: st })
    assert.equal(k, 1)
  }
}
// What a 4xx means for the card / the wait.
assert.equal(reportPollStop(404), 'gone'); assert.equal(reportPollStop(410), 'gone')
assert.equal(reportPollStop(403), 'upgrade'); assert.equal(reportPollStop(401), 'signedout')
assert.equal(reportPollStop(409), null); assert.equal(reportPollStop(500), null)
assert.equal(reportStopText('gone'), REPORT_ENDED_TEXT)

// On screen: no "Build it again" pop-up, no 5-minute give-up, same job kept.
const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const indicator = src('../components/ReportJobsIndicator.tsx')
const bundle = src('./reportBundle.ts')
const mapping = src('./configurableMapping.ts')
assert.equal(/Build it again|alert\(/.test(indicator), false)
assert.ok(indicator.includes('downloadWithRetry('))
// Indicator on a 4xx: 404/410 -> "did not finish", no button; 403/401 -> card dropped.
assert.ok(indicator.includes("if (stop === 'gone') setPhase((p) => ({ ...p, [job.job_id]: 'download-gone' }))\n    else manualDismiss(job.job_id)"))
assert.ok(indicator.includes("else if (p === 'download-gone') subtitle = REPORT_ENDED_TEXT"))
assert.ok(indicator.includes("{(p === 'download-fallback' || p === 'download-held') && ("), 'the Download button never shows for a gone report')
assert.ok(indicator.includes("if (got.value == null) return (got.status != null && reportPollStop(got.status)) || 'held'"))
// Waits stop at once when signed out / no access (no signed-out polling).
for (const s of [bundle, mapping]) assert.ok(s.includes("if (stop === 'upgrade') openReportUpgrade()"))
// Past the hour a parcel/tract job is handed to the indicator, never lost.
assert.ok(bundle.includes('claimed.delete(jobId)\n  reportJobStarted()\n  throw new Error(REPORT_HANDED_TO_INDICATOR_TEXT)'))
assert.ok(!/try again/i.test(REPORT_HANDED_TO_INDICATOR_TEXT))
for (const s of [bundle, mapping]) {
  assert.equal(/within 5 minutes|taking too long|lost touch|5 \* 60 \* 1000/.test(s), false)
  assert.ok(s.includes('reportStillWaiting(') && s.includes('reportErrorText(') && s.includes('reportPollStop('))
}
// Waiting never makes a second report: the create call is outside the wait loop.
const waitLoop = bundle.slice(bundle.indexOf('while (reportStillWaiting('), bundle.indexOf('/** ONE try at the finished'))
assert.equal(waitLoop.includes("method: 'POST'"), false)

// Sandbox proof 12/28: a hand-off to the indicator is not a failure, and a
// failure is said once.
{
  const H = REPORT_HANDED_TO_INDICATOR_TEXT
  assert.deepEqual(reportSendOutcome(1, 2, [{ name: 'Tract Report', error: H }]),
    { ok: true, text: "1 of 2 done. Still building: Tract Report — it will download by itself when it's ready." })
  assert.deepEqual(reportSendOutcome(1, 2, [{ name: 'Tract Report', error: REPORT_ENDED_TEXT }]),
    { ok: false, text: '1 of 2 done. Did not finish: Tract Report.' })
  assert.equal(reportSendOutcome(1, 2, [{ name: 'Tract Report', error: 'KeyError: x' }]).text, '1 of 2 done. Did not finish: Tract Report.')
  assert.equal(reportSendOutcome(1, 2, [{ name: 'Tract Report', error: 'Please try again, or build it with fewer comparables.' }]).text,
    `1 of 2 done. Did not finish: Tract Report — ${REPORT_TOO_MANY_COMPS_TEXT}`)
  assert.equal(reportSendOutcome(1, 3, [{ name: 'A', error: REPORT_ENDED_TEXT }, { name: 'B', error: H }]).text,
    "1 of 3 done. Did not finish: A. Still building: B — it will download by itself when it's ready.")
  assert.equal(reportSendOutcome(0, 5, ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name, error: '' }))).text,
    '0 of 5 done. Did not finish: A, B, C and 2 more.')
  // One report: the hand-off is a calm line, a failure its one sentence.
  assert.deepEqual(reportSendOutcome(0, 1, [{ name: 'A', error: H }]), { ok: true, text: H })
  assert.deepEqual(reportSendOutcome(0, 1, [{ name: 'A', error: REPORT_ENDED_TEXT }]), { ok: false, text: REPORT_ENDED_TEXT })
  for (const f of [[{ name: 'A', error: H }], [{ name: 'A', error: REPORT_ENDED_TEXT }]]) {
    const t = reportSendOutcome(1, 2, f).text
    assert.equal(/did not finish.*did not finish|still building.*did not finish/i.test(t), false, t)
  }
  const panel = readFileSync(new URL('../components/reports/ReportsPanel.tsx', import.meta.url), 'utf8')
  assert.ok(panel.includes('setMsg(reportSendOutcome(r.done, list.length, r.failed.map('))
}

console.log('report wait tests passed')
