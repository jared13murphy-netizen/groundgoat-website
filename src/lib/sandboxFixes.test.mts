// Sandbox browser-test fixes: D9 /upgrade, D10 success banner, D12 firm
// rates wording. Run: node src/lib/sandboxFixes.test.mts
import assert from 'node:assert/strict'
import { billLineText } from './firmTeamBill.ts'
import { readFileSync } from 'node:fs'
import { firmRates, firmLines, firmRateHint, type FirmPerUser } from './planSwitch.ts'

const firm: FirmPerUser = { perUser: true, firstUsers: 3, minUsers: 2, trialDays: 30, monthly: { first: 40, additional: 30 }, annual: { first: 480, additional: 360 } }
assert.equal(firmRates(firm, 'monthly'), '$40/month per user · 2-user minimum · $30/mo for each user after the first 3 · no limit')
assert.equal(firmRates(firm, 'annual'), '$480/year per user · 2-user minimum · $360/yr for each user after the first 3 · no limit')
// 1-3 users: one charge line only (the $30 rate is an explanatory note).
for (const n of [1, 2, 3]) assert.equal(firmLines(n, 'monthly', firm).length, 1)
assert.equal(firmLines(4, 'monthly', firm).length, 2)

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const landing = read('../components/PlanLanding.tsx')
assert.ok(landing.includes('firmRates(planSwitch.firm, cycle)'), '/management-firm shows both rates')
assert.ok(!landing.includes("a ${cycleUnit(cycle) === 'mo' ? 'month' : 'year'} per user"), 'no "$40 a month per user" alone')
const signup = read('../app/signup/page.tsx')
assert.ok(signup.includes('{line.quantity} × {money(line.unitPrice, { cents: true })}/{cycleUnit(billingCycle)}'), 'qty × unit price on every line')
assert.ok(!signup.includes('firmExtraUsersHint') && !signup.includes('add later'), 'no users bought ahead (owner 12/16)')
assert.ok(!signup.includes('Each user after the first'), 'no after-3 rate shown for 1-3 users')
// Round 2 item 4: 1-3 users -> only the first-user rate; 4+ -> both.
assert.equal(firmRateHint(1, 'monthly', firm), '2 × $40.00/mo (2-user minimum)')
assert.equal(firmRateHint(3, 'monthly', firm), '3 × $40.00/mo (users 1–3)')
assert.ok(!firmRateHint(3, 'monthly', firm).includes('$30'))
assert.equal(firmRateHint(5, 'annual', firm), '3 × $480.00/yr (users 1–3) + 2 × $360.00/yr (additional users)')
// Round 2 item 3: plan cards wrap at 320-375 px (no forced one-line notes).
assert.ok(!/text-xs mt-0\.5 whitespace-nowrap/.test(signup), 'price notes may wrap on a phone')
assert.ok(signup.includes('flex flex-wrap justify-between items-start gap-x-3 gap-y-2'))
const team = read('../app/account/team/page.tsx')
assert.ok(team.includes('{billLineText(line, cycleShort(billView.cycle))}'))
// Round 2 item 7: no doubled brackets on the legacy base line.
const landing2 = readFileSync(new URL('../components/PlanLanding.tsx', import.meta.url), 'utf8')
assert.equal(billLineText({ label: 'Base plan (up to 3 users)', quantity: 1, unitPrice: 2400 }, 'yr'), 'Base plan (up to 3 users): 1 × $2,400.00/yr')
assert.equal(billLineText({ label: 'Users 1–3', quantity: 3, unitPrice: 40 }, 'mo'), 'Users 1–3: 3 × $40.00/mo')
assert.ok(!landing2.includes('firmRates(planSwitch.firm, cycle) : `${price.amount}/${price.unit}`} after that'), 'no "after after that"')
const home = readFileSync(new URL('../components/HomePage.tsx', import.meta.url), 'utf8')
assert.ok(home.includes("alt={nationwide ? 'Ground Goat Explore Map — every U.S. state covered' : 'Ground Goat Explore Map'}"))
const terms = readFileSync(new URL('../app/terms/page.tsx', import.meta.url), 'utf8')
assert.ok(!terms.includes('Every subscription begins with a 30-day free trial') && terms.includes('If you come back after using your free trial, you are charged when you subscribe'))
// Discounted add-user price: now the server's quote (addUserQuote.test.mts).

const upgrade = read('../app/upgrade/page.tsx')
assert.ok(upgrade.includes('/account/subscription?add=${encodeURIComponent(full)}') && upgrade.includes("'/account/subscription?addState=1'"), 'D9: lands with the every-state message')
const account = read('../app/account/page.tsx')
assert.ok(account.includes("'You now have access to your selected areas.'") && account.includes('every U.S. state'), 'D10: OFF kept, ON every state')
console.log('PASS sandbox fixes')
