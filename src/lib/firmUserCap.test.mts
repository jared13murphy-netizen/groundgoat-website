// No user limit for per-user firms (owner 12/16, round 9). Every cap on the
// Team page comes from the server's max_users (null = none).
// Run: node src/lib/firmUserCap.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readFirmBill, userCap, userCapText } from './firmTeamBill.ts'
import { readAddUserQuote } from './addUserQuote.ts'
import { billDate } from './billDate.ts'

const fmt = (d: unknown) => billDate(d, 'long')
const old = readFirmBill({ per_user: false, cycle: 'annual', users: 4, paid_seats: 5, max_users: 10, lines: [], total: 2519.88, price_change: null })!
assert.equal(userCap(old, null), 10)
assert.equal(userCapText(old, null, fmt), 'Up to 10 users total')

const window = readFirmBill({ per_user: false, cycle: 'annual', users: 4, paid_seats: 5, max_users: 10, lines: [], total: 2519.88,
  price_change: { on: '2027-01-10', today_total: 2519.88, new_total: 1800, new_lines: [], max_users_now: 10, max_users_after: null } })!
assert.equal(userCap(window, null), 10, 'old plan keeps 10 until the change')
assert.equal(userCapText(window, null, fmt), 'Up to 10 users until January 10, 2027, then no limit')

for (const users of [3, 40]) {
  const pu = readFirmBill({ per_user: true, cycle: 'monthly', users, paid_seats: users, billed_users: users, max_users: null, lines: [], total: 1 })!
  assert.equal(userCap(pu, 10), null, `per-user ${users} users: no cap, even if an older Team field said 10`)
  assert.equal(userCapText(pu, 10, fmt), null, `per-user ${users} users: no limit text`)
}
// an older server that sends max_users 10 for a per-user firm is still uncapped
assert.equal(userCap(readFirmBill({ per_user: true, cycle: 'monthly', users: 40, paid_seats: 40, max_users: 10, lines: [], total: 1 }), 10), null)
// older server without pricing.max_users: the Team answer's max_total_users
assert.equal(userCap(readFirmBill({ per_user: false, cycle: 'annual', users: 3, paid_seats: 3, lines: [], total: 2400 }), 10), 10)

// add-user quote max_users
assert.equal(readAddUserQuote({ charge_now: 0, cycle: 'annual', max_users: 10 })!.maxUsers, 10)
assert.equal(readAddUserQuote({ charge_now: 40, cycle: 'monthly', max_users: null })!.maxUsers, null)
assert.equal(readAddUserQuote({ charge_now: 40, cycle: 'monthly' })!.maxUsers, undefined)

// Page: every cap from the server; no fixed 10 / 50 left in the controls
const page = readFileSync(new URL('../app/account/team/page.tsx', import.meta.url), 'utf8')
assert.ok(page.includes('const cap = userCap(bill, maxTotalUsers)'))
assert.ok(page.includes('const remaining = cap == null ? null : Math.max(0, cap - maxSeats)'))
assert.ok(page.includes('setSeatsToAdd(v => (remaining == null ? v + 1 : Math.min(remaining, v + 1)))'))
assert.ok(page.includes('{capText && <span className="text-[11px] text-gg-gray-500">{capText}</span>}'))
assert.ok(page.includes('data-testid="invite-cap">{dialogCapText}'))
assert.ok(!/maxTotalUsers == null \? 50|Up to \{maxTotalUsers\}|up to \$\{maxTotalUsers\}/.test(page))
// Marketing: the 10-user wording stays switch-OFF only; corporate pricing is gone (owner 12/16)
const home = readFileSync(new URL('../components/HomePage.tsx', import.meta.url), 'utf8')
assert.ok(home.includes("{firmPerUser ? firmPrice.note : '+$9.99/mo per user after 3 (up to 10)'}"))
import { readdirSync, existsSync } from 'node:fs'
assert.ok(!existsSync(new URL('../components/CorporateContact.tsx', import.meta.url)), 'corporate contact removed')
{
  const root = new URL('..', import.meta.url)
  for (const rel of readdirSync(root, { recursive: true }) as string[]) {
    if (!/\.(ts|tsx)$/.test(rel) || /\.test\./.test(rel)) continue
    const src = readFileSync(new URL(rel, root), 'utf8')
    assert.ok(!/CorporatePlansLink|CorporateContact|contact\/corporate|corporate plans?|more than 10 users/i.test(src), `corporate pricing left in ${rel}`)
  }
}
console.log('PASS firm user cap from the server')
