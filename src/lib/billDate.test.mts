// Run: node src/lib/billDate.test.mts  (try also: TZ=Asia/Tokyo / TZ=UTC)
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { billDate } from './billDate.ts'

// Date-only server values: the calendar day, whatever the viewer's zone.
assert.equal(billDate('2027-01-15'), 'January 15, 2027')
assert.equal(billDate('2027-01-15', 'short'), 'Jan 15, 2027')
assert.equal(billDate('2027-01-15', 'monthDay'), 'Jan 15')
// Timestamps: the US Central day. 03:00 UTC on Jan 16 is still Jan 15 in Chicago.
assert.equal(billDate('2027-01-16T03:00:00Z'), 'January 15, 2027')
assert.equal(billDate('2027-01-16T03:00:00+00:00', 'monthDay'), 'Jan 15')
assert.equal(billDate(Date.UTC(2027, 0, 16, 3) / 1000), 'January 15, 2027', 'unix seconds')
assert.equal(billDate(new Date(Date.UTC(2027, 6, 1, 4, 59))), 'June 30, 2027', 'CDT')
assert.equal(billDate('2027-01-16T12:00:00Z'), 'January 16, 2027')
// Missing / bad: null, never "Invalid Date".
for (const bad of [null, undefined, '', 'soon', NaN, {}, []]) assert.equal(billDate(bad), null)

// Every renewal / next-bill / trial-end / bill-drops date goes through it.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const sites: [string, string][] = [
  ['../app/account/subscription/page.tsx', 'billDate(dateString)'],
  ['../app/account/subscription/page.tsx', 'billDate(renewRow?.current_period_end)'],
  ['../app/account/team/page.tsx', 'nextBillText(billView, billDate)'],
  ['../app/account/team/page.tsx', "billDate(bill?.nextBillDate, 'monthDay') || billDate(trialEnd, 'monthDay')"],
  ['../app/account/team/page.tsx', 'removedMessage(removed?.bill_drops_on, billDate, removed?.next_bill, { trialing'],
  ['../app/account/team/page.tsx', "nextBillDate: billDate(bill?.nextBillDate, 'long')"],
  ['../app/account/profile/page.tsx', 'billDate(iso)'],
  ['../app/upgrade/page.tsx', 'billDate((activeSub as any).trial_end)'],
  ['../app/admin/users/page.tsx', "billDate(dateString, 'short')"],
  ['../components/admin/UserDetailInfo.tsx', "billDate(iso, 'short')"],
]
for (const [f, needle] of sites) assert.ok(read(f).includes(needle), `${f}: ${needle}`)
for (const f of ['../app/account/subscription/page.tsx', '../app/account/team/page.tsx', '../app/account/profile/page.tsx', '../app/upgrade/page.tsx'])
  assert.ok(!read(f).includes('toLocaleDateString'), `${f}: no local-zone date formatting left`)
console.log('PASS bill date')
