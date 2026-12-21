// Manage Users filters (owner 12/21): Plan + Next payment.
// Run: node src/lib/manageUsersFilters.test.mts  (try also: TZ=Asia/Tokyo / TZ=UTC)
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  PLAN_FILTERS, userListQuery, centralToday, quickPickRange, activeQuickPick,
  nextPaymentCell, summaryLine, priceCell, thenLine, sourceTitle, nextChargeLine, daysUntil, OWN_LIVE_KINDS, type UserListFilters,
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
const pick = (c: ReturnType<typeof cell>) => ({ main: c.main, sub: c.sub, tone: c.tone })
assert.deepEqual(pick(cell({ ...base, kind: 'charge', date: '2027-01-10', amount: 299, source: 'stripe' })),
  { main: 'Jan 10, 2027', sub: '$299.00', tone: 'normal' })
// Apple now has its amount (renewal price, or the App Store price, labelled).
const apple = cell({ ...base, kind: 'charge', date: '2027-01-10', amount: 499.99, source: 'apple',
  amount_source: 'apple_renewal_info', amount_source_label: 'Apple renewal price' })
assert.deepEqual(pick(apple), { main: 'Jan 10, 2027', sub: '$499.99', tone: 'normal' })
assert.equal(apple.title, 'Amount: Apple renewal price')
// Never a guess: an unknown amount says so, and why on hover.
const unknown = cell({ ...base, kind: 'charge', date: '2027-01-10', source: 'apple', why_unknown: 'Apple product not recorded' })
assert.equal(unknown.sub, 'Amount not known')
assert.equal(unknown.title, 'Amount not known: Apple product not recorded')
assert.deepEqual(pick(cell({ ...base, kind: 'trial_ends', date: '2026-12-31', amount: 199, source: 'stripe' })),
  { main: 'Dec 31, 2026', sub: 'Trial ends, first charge $199.00', tone: 'normal' })
// The owner's firm: next charge $2,723.19 (pending seat changes), then $2,507.43 a year.
const firm = { ...base, kind: 'charge' as const, date: '2027-02-11', amount: 2723.19, recurring_amount: 2507.43,
  billing_cycle: 'annual', source: 'stripe', notes: ['pending_changes'],
  amount_source_label: "Stripe's upcoming invoice" }
assert.equal(cell(firm).sub, '$2,723.19')
assert.equal(cell(firm).then, 'then $2,507.43 per year')
assert.equal(thenLine({ ...firm, recurring_amount: 2723.19 }), null)
assert.equal(sourceTitle(firm), "Amount: Stripe's upcoming invoice · Includes changes waiting on the next bill")
// The customer's own page (website and app) words the same figure.
assert.equal(nextChargeLine(firm, billDate), 'Next charge $2,723.19 on Feb 11, 2027 · then $2,507.43 per year')
assert.equal(nextChargeLine({ ...base, kind: 'trial_ends', date: '2026-12-31', amount: 199, source: 'apple' }, billDate),
  'Free trial ends Dec 31, 2026 · first charge $199.00')
assert.equal(nextChargeLine({ ...base, kind: 'ends', date: '2027-01-05', source: 'apple' }, billDate),
  'Renewal is off · plan ends Jan 5, 2027')
assert.equal(nextChargeLine({ ...base, kind: 'past_due', amount: 299, source: 'stripe' }, billDate),
  'Payment failed · $299.00 due · update your payment method')
assert.equal(nextChargeLine({ ...base, kind: 'firm_pays' }, billDate), 'Paid by your firm')
assert.equal(nextChargeLine({ ...base, kind: 'staff' }, billDate), null)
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
  '3 of 302 users · 3 upcoming payments: $797.00 from 2 (1 amount not known)')
assert.equal(summaryLine({ users: 1, upcoming_payments: 1, known_amount_total: 0, amount_unknown: 1, past_due: 0 }, 302),
  '1 of 302 users · 1 upcoming payment: $0.00 (1 amount not known)')
assert.equal(summaryLine({ users: 302, upcoming_payments: 0, known_amount_total: 0, amount_unknown: 0, past_due: 2 }, 302),
  '302 of 302 users · no upcoming payments · 2 past due')
assert.equal(summaryLine(null, 5), '')

// One answer per row (owner 12/21): Price never contradicts Next payment.
const np = (kind: string, amount: number | null = 10) =>
  ({ kind, date: '2027-01-05', amount, source: 'stripe', billing_cycle: 'monthly' }) as Parameters<typeof priceCell>[0]
assert.deepEqual(priceCell(np('past_due'), 0), { text: 'Not paid', tone: 'bad' })
assert.deepEqual(priceCell(np('past_due'), 25), { text: 'Not paid', tone: 'bad' })
assert.deepEqual(priceCell(np('trial_ends'), 0), { text: 'Trial', tone: 'warn' })
assert.deepEqual(priceCell(np('firm_pays'), 0), { text: 'Firm pays', tone: 'muted' })
assert.deepEqual(priceCell(np('free'), 0), { text: 'Free', tone: 'muted' })
assert.deepEqual(priceCell(np('staff'), 0), { text: '–', tone: 'muted' })
assert.deepEqual(priceCell(np('none'), 0), { text: '–', tone: 'muted' })
assert.deepEqual(priceCell(np('not_billed'), 0), { text: 'Not billed', tone: 'muted' })
assert.deepEqual(priceCell(np('charge'), 24.99), { text: '$24.99/mo', tone: 'normal' })
assert.deepEqual(priceCell(np('charge'), 0), { text: '$0', tone: 'warn' })
assert.deepEqual(priceCell(np('ends'), 24.99), { text: '$24.99/mo', tone: 'normal' })
assert.deepEqual(priceCell(np('ends'), 0), { text: '–', tone: 'muted' })
assert.deepEqual(priceCell(null, 50), { text: '–', tone: 'muted' })
// Every kind the Next payment cell knows gets a Price answer that agrees with it.
for (const k of ['charge', 'trial_ends', 'past_due', 'ends', 'not_billed', 'firm_pays', 'free', 'staff', 'none']) {
  const c = nextPaymentCell(np(k), billDate), p = priceCell(np(k), 30)
  if (c.tone === 'bad') assert.equal(p.tone, 'bad', k)
  if (c.main === 'No payment' && k !== 'ends') assert.ok(!p.text.includes('$'), `${k}: no price when nothing is billed`)
}
assert.deepEqual(OWN_LIVE_KINDS, ['charge', 'trial_ends', 'past_due', 'ends'])
// Trial days count whole US Central days: 03:00 UTC Jan 1 is still Dec 31 in Chicago.
assert.equal(daysUntil('2027-01-05', newYearsEveCT, TZ), 5)
assert.equal(daysUntil('2026-12-31', newYearsEveCT, TZ), 0)
assert.equal(daysUntil('2026-12-30', newYearsEveCT, TZ), -1)

// The screen uses these, the server does the filtering (no local re-filter),
// and the new buttons are solid fills.
const page = readFileSync(new URL('../app/admin/users/page.tsx', import.meta.url), 'utf8')
for (const needle of ['userListQuery(', 'quickPickRange(', 'nextPaymentCell(user.next_payment, billDate)', 'BUSINESS_TIME_ZONE', 'summaryLine(',
  'PLAN_FILTERS', 'data-testid="plan-filter"', 'data-testid="next-payment-from"',
  'data-testid="next-payment-to"', 'data-testid="list-summary"', 'Next payment',
  'priceCell(user.next_payment, user.total_monthly)', 'OWN_LIVE_KINDS.includes(np.kind)', 'getBillingLine(user)'])
  assert.ok(page.includes(needle), `page: ${needle}`)
assert.ok(!page.includes('const filteredUsers = users.filter('), 'filtering is on the server now')
// The old Sub / Billing columns read the first row even when it had ended
// ("No Sub" beside a past-due plan); they are gone, and nothing on the row
// reads the raw status or count any more.
for (const gone of ['No Sub', 'getSubscriptionStatusBadge', 'user.subscription_status', 'user.subscription_count', '>Sub</th>', '>Billing</th>', 'Referred By</th>'])
  assert.ok(!page.includes(gone), `page still has: ${gone}`)
// Ten columns (nine without Actions), and every row spans them all.
const heads = (page.slice(page.indexOf('<thead>'), page.indexOf('</thead>')).match(/<th /g) || []).length
assert.equal(heads, 10)
assert.equal((page.match(/colSpan=\{canEdit \? 10 : 9\}/g) || []).length, 2)
assert.ok(!/bg-gg-pink\/\d+[^"]*border/.test(page), 'no tinted fill + outline buttons')
// 12/21: the button sat on the plan line ("NoneBilling details")
assert.match(page, /className="block text-gg-pink text-\[10px\] hover:underline mt-0\.5"\s+data-testid=\{`billing-details-/)
console.log('PASS manage users filters')
