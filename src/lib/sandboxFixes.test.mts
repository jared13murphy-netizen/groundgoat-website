// Sandbox browser-test fixes: D9 /upgrade, D10 success banner, D12 firm
// rates wording. Run: node src/lib/sandboxFixes.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { firmRates, firmLines, type FirmPerUser } from './planSwitch.ts'

const firm: FirmPerUser = { perUser: true, firstUsers: 3, trialDays: 30, monthly: { first: 40, additional: 30 }, annual: { first: 480, additional: 360 } }
assert.equal(firmRates(firm, 'monthly'), '$40/month per user for the first 3, $30 for each one after')
assert.equal(firmRates(firm, 'annual'), '$480/year per user for the first 3, $360 for each one after')
// 1-3 users: one charge line only (the $30 rate is an explanatory note).
for (const n of [1, 2, 3]) assert.equal(firmLines(n, 'monthly', firm).length, 1)
assert.equal(firmLines(4, 'monthly', firm).length, 2)

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const landing = read('../components/PlanLanding.tsx')
assert.ok(landing.includes('firmRates(planSwitch.firm, cycle)'), '/management-firm shows both rates')
assert.ok(!landing.includes("a ${cycleUnit(cycle) === 'mo' ? 'month' : 'year'} per user"), 'no "$40 a month per user" alone')
const signup = read('../app/signup/page.tsx')
assert.ok(signup.includes('{line.quantity} × {money(line.unitPrice)}/{cycleUnit(billingCycle)}'), 'qty × unit price on every line')
assert.ok(signup.includes('firmUsers <= firmPricing.firstUsers'), 'after-3 rate only as a note')
const team = read('../app/account/team/page.tsx')
assert.ok(team.includes('({line.quantity} × {money(line.unitPrice)}/{cycleShort(billView.cycle)})'))

const upgrade = read('../app/upgrade/page.tsx')
assert.ok(upgrade.includes('/account/subscription?add=${encodeURIComponent(full)}') && upgrade.includes("'/account/subscription?addState=1'"), 'D9: lands with the every-state message')
const account = read('../app/account/page.tsx')
assert.ok(account.includes("'You now have access to your selected areas.'") && account.includes('every U.S. state'), 'D10: OFF kept, ON every state')
console.log('PASS sandbox fixes')
