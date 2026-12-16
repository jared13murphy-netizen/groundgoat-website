// The server's plan switches + firm price display (CONTRACT §1, §2.1, §7).
// Run: node src/lib/planSwitch.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  parsePricing, resolveSwitch, firmLines, firmTotal, firmNextUserPrice, firmPriceDisplay, money,
  statePlanPriceNote, planLabel, type FirmLegacy, type FirmPerUser,
} from './planSwitch.ts'

const LEGACY: FirmLegacy = { perUser: false, annualBase: 2400, annualPerAdditionalUser: 119.88, includedUsers: 3, maxUsers: 10, trialDays: 30 }

// ── GET /api/pricing, as each server sends it ─────────────────────────────
const ON_BODY = {
  nationwide: true, max_states: 5, trial_days: 30,
  plans: { basic_state: { label: 'Basic', monthly: { price: 4.99, first_state: 4.99, additional_state: 2.5 } } },
  firm: {
    label: 'Management Firm', per_user_pricing: true, first_users: 3, trial_days: 30,
    monthly: { first_user_price: 40.0, additional_user_price: 30.0 },
    annual: { first_user_price: 480.0, additional_user_price: 360.0 },
    map_it_seat: { monthly: 0.0, annual: 0.0 },
  },
}
const OFF_BODY = {
  nationwide: false, max_states: 5,
  firm: { label: 'Management Firm', per_user_pricing: false, annual_base: 2400.0, annual_per_additional_user: 119.88, included_users: 3, max_users: 10, trial_days: 30 },
}
const OLD_BODY = { max_states: 5, plans: {} } // today's endpoint: no switch fields

const on = resolveSwitch(parsePricing(ON_BODY), LEGACY)
assert.equal(on.nationwide, true)
assert.equal(on.firm.perUser, true)
const perUser = on.firm as FirmPerUser
assert.deepEqual(perUser.monthly, { first: 40, additional: 30 })
assert.deepEqual(perUser.annual, { first: 480, additional: 360 })
assert.equal(perUser.firstUsers, 3)

const off = resolveSwitch(parsePricing(OFF_BODY), LEGACY)
assert.equal(off.nationwide, false)
assert.deepEqual(off.firm, LEGACY)

const old = resolveSwitch(parsePricing(OLD_BODY), LEGACY)
assert.equal(old.nationwide, false, 'older server = OFF')
assert.deepEqual(old.firm, LEGACY, 'no firm block = the website list price')

// Nationwide ON with the firm switch still OFF: independent switches.
const mixed = resolveSwitch(parsePricing({ ...OFF_BODY, nationwide: true }), LEGACY)
assert.equal(mixed.nationwide, true)
assert.equal(mixed.firm.perUser, false)

// Unreadable answers fall back (to the cache, else OFF) — never turn ON.
for (const bad of [null, undefined, 'x', 42, [], { nationwide: 'true' }]) {
  const sw = resolveSwitch(parsePricing(bad), LEGACY)
  assert.equal(sw.nationwide, false, `bad body ${JSON.stringify(bad)}`)
  assert.equal(sw.firm.perUser, false)
}
// per_user_pricing true but no prices: keep the list price (never show $0)
assert.equal(resolveSwitch(parsePricing({ firm: { per_user_pricing: true } }), LEGACY).firm.perUser, false)
// a firm with no cap on the old shape
const noCap = parsePricing({ firm: { per_user_pricing: false, annual_base: 2400, annual_per_additional_user: 119.88, max_users: null } })
assert.equal(noCap?.firm && !noCap.firm.perUser && noCap.firm.maxUsers, null)

// ── Firm price math (same rule as firm_pricing.firm_line_items) ──────────
// sizes from the test matrix (§11 row 9): 1, 3, 4, 10, 25 × both cycles
const expect: Record<number, [number, number]> = { 1: [80, 960], 3: [120, 1440], 4: [150, 1800], 10: [330, 3960], 25: [780, 9360] }
for (const [n, [m, a]] of Object.entries(expect)) {
  assert.equal(firmTotal(Number(n), 'monthly', perUser), m, `${n} users monthly`)
  assert.equal(firmTotal(Number(n), 'annual', perUser), a, `${n} users annual`)
  const lines = firmLines(Number(n), 'monthly', perUser)
  assert.equal(lines.reduce((s, l) => s + l.amount, 0), m, 'total = sum of lines')
  assert.equal(lines.reduce((s, l) => s + l.quantity, 0), Math.max(Number(n), 2), 'every billed user on a line (2-user minimum)')
}
assert.deepEqual(firmLines(1, 'monthly', perUser), [{ label: '2-user minimum', quantity: 2, unitPrice: 40, amount: 80 }])
assert.equal(perUser.minUsers, 2, 'default minimum when the server sends none')
assert.deepEqual(firmLines(5, 'monthly', perUser), [
  { label: 'Users 1–3', quantity: 3, unitPrice: 40, amount: 120 },
  { label: 'Additional users', quantity: 2, unitPrice: 30, amount: 60 },
])
assert.equal(firmLines(0, 'monthly', perUser)[0].quantity, 2, 'never fewer than the minimum')
assert.equal(firmNextUserPrice(1, 'monthly', perUser), 0, 'the 2nd user is covered by the minimum')
assert.equal(firmNextUserPrice(2, 'monthly', perUser), 40, 'the third user is still a first-3 user')
assert.equal(firmNextUserPrice(3, 'monthly', perUser), 30)
assert.equal(firmNextUserPrice(3, 'annual', perUser), 360)
// today's price
assert.equal(firmTotal(3, 'annual', LEGACY), 2400)
assert.equal(firmTotal(5, 'annual', LEGACY), 2639.76)

// ── What the pricing cards say ───────────────────────────────────────────
assert.deepEqual(firmPriceDisplay(perUser, 'monthly'), {
  amount: '$40', unit: 'month per user',
  note: '2-user minimum · $30/mo for each user after the first 3 · no limit', billed: 'Billed monthly',
})
assert.equal(firmPriceDisplay(perUser, 'annual').amount, '$480')
assert.equal(firmPriceDisplay(perUser, 'annual').billed, 'Billed annually')
assert.ok(!/up to 10/.test(firmPriceDisplay(perUser, 'monthly').note), 'no cap with per-user pricing')
const legacyCard = firmPriceDisplay(LEGACY, 'monthly')
assert.equal(legacyCard.amount, '$2,400')
assert.equal(legacyCard.unit, 'year')
assert.equal(legacyCard.billed, 'Billed annually', 'today: annual whatever the toggle says')
assert.ok(legacyCard.note.includes('$9.99/mo') && legacyCard.note.includes('up to 10'))
assert.equal(money(29.5), '$29.50')
assert.equal(money(2400), '$2,400')

assert.equal(statePlanPriceNote(true, 'monthly', 2.5, 5), 'every U.S. state')
assert.equal(statePlanPriceNote(false, 'monthly', 2.5, 5), 'first state · +$2.50/mo each additional state (up to 5)')
assert.equal(statePlanPriceNote(false, 'annual', 30, 5), 'first state · +$30/yr each additional state (up to 5)')

// Display names never follow the switch (CONTRACT I5).
assert.equal(planLabel('basic_state'), 'Basic')
assert.equal(planLabel('premium_state'), 'Premium')
assert.equal(planLabel('firm'), 'Management Firm')
assert.equal(planLabel('county'), 'County')

// Wiring: the marketing pages render per request and read the switch at
// most once a minute (never stale-on-first-visit ISR), and nothing on the site still says "Basic State"/"Premium State".
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
for (const page of ['../app/page.tsx', '../app/basic/page.tsx', '../app/premium/page.tsx', '../app/management-firm/page.tsx', '../app/terms/page.tsx']) {
  const src = read(page)
  assert.ok(src.includes("export const dynamic = 'force-dynamic'") && !/export const revalidate/.test(src), `${page} renders per request (switch <= 60 s old)`)
  assert.ok(src.includes('getPlanSwitch()'), `${page} reads the switch on the server`)
}
const pricing = read('../config/pricing.ts')
assert.ok(pricing.includes("name: 'Basic',") && pricing.includes("name: 'Premium',"))
const home = read('../components/HomePage.tsx')
assert.ok(!home.includes('Interactive Map\n'), 'Basic card no longer lists the website map')
assert.ok(home.includes('!firmPerUser && <CorporatePlansLink'), 'no "more than 10 users" path with per-user pricing')
const team = read('../app/account/team/page.tsx')
assert.ok(!team.includes('mailto:'), 'team page: no contact-us path')
assert.ok(team.includes('inviteResultMessage(') && team.includes('bill_drops_on'), 'team page shows the server amounts')
assert.ok(read('./firmTeamBill.ts').includes('b.charged_now'), 'charged_now read in the shared helper')
console.log('PASS plan switch + firm prices')
