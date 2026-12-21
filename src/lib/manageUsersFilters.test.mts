// Manage Users filters (owner 12/21): Plan + Next payment.
// Run: node src/lib/manageUsersFilters.test.mts  (try also: TZ=Asia/Tokyo / TZ=UTC)
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  PLAN_FILTERS, userListQuery, centralToday, quickPickRange, activeQuickPick,
  nextPaymentCell, summaryLine, type UserListFilters,
} from './manageUsersFilters.ts'
import { billDate, BUSINESS_TIME_ZONE } from './billDate.ts'

const TZ = BUSINESS_TIME_ZONE
const cell = (np: Parameters<typeof nextPaymentCell>[0]) => nextPaymentCell(np, billDate)

// Exactly the owner's six choices, in his order.
assert.deepEqual(PLAN_FILTERS.map(p => p.label),
  ['All', 'Premium', 'Basic', 'Management Firm', 'Ground Goat Staff', 'None'])

// Request: nothing set -> no query (the full list, as before).
const none: UserListFilters = { search: '', accountType: 'all', plan: 'all', from: '', to: '',
  pastDueOnly: false, sortByNextPayment: false, sortDir: 'asc' }
assert.equal(userListQuery(none), '')
// Every filter goes to the server together, so counts are right for the whole list.
assert.equal(userListQuery({ ...none, search: ' smith ', accountType: 'firm_admin', plan: 'firm',
  from: '2027-01-01', to: '2027-01-31', pastDueOnly: true, sortByNextPayment: true, sortDir: 'desc' }),
  '?search=smith&account_type=firm_admin&plan=firm&next_payment_from=2027-01-01&next_payment_to=2027-01-31&past_due=true&sort=next_payment&sort_dir=desc')
assert.equal(userListQuery({ ...none, plan: 'none' }), '?plan=none')

// Today is the US Central day, whatever the viewer's zone: 03:00 UTC Jan 1 = Dec 31 in Chicago.
const newYearsEveCT = new Date(Date.UTC(2027, 0, 1, 3))
assert.deepEqual(centralToday(newYearsEveCT, TZ), [2026, 12, 31])
assert.deepEqual(quickPickRange('next7', newYearsEveCT, TZ), ['2026-12-31', '2027-01-06'])
assert.deepEqual(quickPickRange('next30', newYearsEveCT, TZ), ['2026-12-31', '2027-01-29'])
assert.deepEqual(quickPickRange('thisMonth', newYearsEveCT, TZ), ['2026-12-01', '2026-12-31'])
assert.deepEqual(quickPickRange('nextMonth', newYearsEveCT, TZ), ['2027-01-01', '2027-01-31'])
// Month ends: February in a leap year, and a 30-day month.
const jan31 = new Date(Date.UTC(2028, 0, 31, 18))
assert.deepEqual(quickPickRange('nextMonth', jan31, TZ), ['2028-02-01', '2028-02-29'])
assert.deepEqual(quickPickRange('thisMonth', new Date(Date.UTC(2027, 3, 15, 18)), TZ), ['2027-04-01', '2027-04-30'])
// Across the daylight-saving change (Mar 14, 2027).
assert.deepEqual(quickPickRange('next7', new Date(Date.UTC(2027, 2, 12, 18)), TZ), ['2027-03-12', '2027-03-18'])
assert.equal(activeQuickPick('2027-01-01', '2027-01-31', newYearsEveCT, TZ), 'nextMonth')
assert.equal(activeQuickPick('2027-01-01', '2027-01-30', newYearsEveCT, TZ), null)

// Cells: every kind of subscriber.
const base = { date: null, amount: null, source: null, billing_cycle: null }
assert.deepEqual(cell({ ...base, kind: 'charge', date: '2027-01-10', amount: 299, source: 'stripe' }),
  { main: 'Jan 10, 2027', sub: '$299.00', tone: 'normal' })
assert.deepEqual(cell({ ...base, kind: 'charge', date: '2027-01-10', source: 'apple' }),
  { main: 'Jan 10, 2027', sub: 'Apple sets the amount', tone: 'normal' })
assert.deepEqual(cell({ ...base, kind: 'trial_ends', date: '2026-12-31', amount: 199, source: 'stripe' }),
  { main: 'Dec 31, 2026', sub: 'Trial ends, first charge $199.00', tone: 'normal' })
// Cancelled at period end: never shown as a payment, the end date reads as an end.
const ends = cell({ ...base, kind: 'ends', date: '2027-01-05', source: 'stripe' })
assert.equal(ends.main, 'No payment')
assert.equal(ends.sub, 'Plan ends Jan 5, 2027')
assert.equal(cell({ ...base, kind: 'past_due', amount: 199, source: 'stripe' }).main, 'Past due')
assert.equal(cell({ ...base, kind: 'past_due', amount: 199 }).tone, 'bad')
assert.equal(cell({ ...base, kind: 'firm_pays' }).sub, 'Paid by the firm')
assert.equal(cell({ ...base, kind: 'free' }).sub, 'Free account')
assert.equal(cell({ ...base, kind: 'staff' }).sub, 'Staff')
assert.equal(cell({ ...base, kind: 'not_billed' }).sub, 'Not billed through Stripe or Apple')
assert.equal(cell({ ...base, kind: 'none' }).main, '–')
assert.equal(cell(null).main, '–')

// Total line.
assert.equal(summaryLine({ users: 3, upcoming_payments: 3, known_amount_total: 797, amount_unknown: 1, past_due: 0 }, 302),
  '3 of 302 users · 3 upcoming payments: $797.00 from 2 (1 Apple amount not known)')
assert.equal(summaryLine({ users: 1, upcoming_payments: 1, known_amount_total: 0, amount_unknown: 1, past_due: 0 }, 302),
  '1 of 302 users · 1 upcoming payment: $0.00 (1 Apple amount not known)')
assert.equal(summaryLine({ users: 302, upcoming_payments: 0, known_amount_total: 0, amount_unknown: 0, past_due: 2 }, 302),
  '302 of 302 users · no upcoming payments · 2 past due')
assert.equal(summaryLine(null, 5), '')

// The screen uses these, the server does the filtering (no local re-filter),
// and the new buttons are solid fills.
const page = readFileSync(new URL('../app/admin/users/page.tsx', import.meta.url), 'utf8')
for (const needle of ['userListQuery(', 'quickPickRange(', 'nextPaymentCell(user.next_payment, billDate)', 'BUSINESS_TIME_ZONE', 'summaryLine(',
  'PLAN_FILTERS', 'data-testid="plan-filter"', 'data-testid="next-payment-from"',
  'data-testid="next-payment-to"', 'data-testid="list-summary"', 'Next payment'])
  assert.ok(page.includes(needle), `page: ${needle}`)
assert.ok(!page.includes('const filteredUsers = users.filter('), 'filtering is on the server now')
assert.ok(!/bg-gg-pink\/\d+[^"]*border/.test(page), 'no tinted fill + outline buttons')
console.log('PASS manage users filters')
