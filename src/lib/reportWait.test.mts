// Run: node src/lib/reportWait.test.mts
// Reports are never given up for being slow and never say "try again"
// (owner 12/28: "I never want to ask someone to try to download a report again").
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  reportPollDelayMs, reportStillWaiting, reportErrorText, downloadWithRetry,
  REPORT_ENDED_TEXT, REPORT_FAST_WAIT_MS, REPORT_MAX_WAIT_MS, REPORT_SLOW_POLL_MS,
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
for (const bad of [
  'This report took too long to build and was stopped. Please try again, or build it with fewer comparables.',
  'This report could not be built after several tries. Please try again, or build it with fewer comparables.',
  'That report could not be downloaded. Build it again.',
  'ValueError: unknown report kind',
  'RuntimeError: the email did not send',
  'That report could not be downloaded (503).',
  'Report is being fetched, try again',
  '', null, undefined,
]) assert.equal(reportErrorText(bad), REPORT_ENDED_TEXT, String(bad))

// Download: no file → asked again by itself, 3 tries; a 4xx is final; a file returns at once.
{
  let n = 0
  assert.equal(await downloadWithRetry(async () => { n++; if (n < 3) throw new TypeError('Failed to fetch'); return { status: 200, value: 'pdf' } }, noSleep), 'pdf')
  assert.equal(n, 3)
  let m = 0
  assert.equal(await downloadWithRetry(async () => { m++; return { status: 503, value: null } }, noSleep), null)
  assert.equal(m, 3)
  let k = 0
  assert.equal(await downloadWithRetry(async () => { k++; return { status: 409, value: null } }, noSleep), null)
  assert.equal(k, 1)
}

// On screen: no "Build it again" pop-up, no 5-minute give-up, same job kept.
const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const indicator = src('../components/ReportJobsIndicator.tsx')
const bundle = src('./reportBundle.ts')
const mapping = src('./configurableMapping.ts')
assert.equal(/Build it again|alert\(/.test(indicator), false)
assert.ok(indicator.includes('downloadWithRetry('))
for (const s of [bundle, mapping]) {
  assert.equal(/within 5 minutes|taking too long|lost touch|5 \* 60 \* 1000/.test(s), false)
  assert.ok(s.includes('reportStillWaiting(') && s.includes('reportErrorText('))
}
// Waiting never makes a second report: the create call is outside the wait loop.
const waitLoop = bundle.slice(bundle.indexOf('while (reportStillWaiting('), bundle.indexOf('/** ONE try at the finished'))
assert.equal(waitLoop.includes("method: 'POST'"), false)

console.log('report wait tests passed')
