// Sandbox walk-through 12/16: no state wording on firm / nationwide plan
// screens, neutral plan URLs, cents on every bill, list price only when it
// differs, solid Cancel buttons. Run: node src/lib/walkThrough1216.test.mts
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { money } from './planSwitch.ts'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')

// 1. "states" only for a state plan; firm member / nationwide never see it
const sub = read('../app/account/subscription/page.tsx')
assert.ok(sub.includes("{sellNationwide || isFirmMember() || user?.account_type === 'firm_admin' ? 'Manage your plan and billing'"))
const account = read('../app/account/page.tsx')
assert.ok(account.includes(": newPlanNationwide ? 'Manage your plan and billing'"))
// neutral routes; old ones redirect (ads keep working); sitemap lists the new ones
assert.ok(existsSync(new URL('../app/premium/page.tsx', import.meta.url)) && existsSync(new URL('../app/basic/page.tsx', import.meta.url)))
assert.ok(!existsSync(new URL('../app/premium-state', import.meta.url)) && !existsSync(new URL('../app/basic-state', import.meta.url)))
const nextConfig = read('../../next.config.js')
assert.ok(nextConfig.includes("{ source: '/premium-state', destination: '/premium', permanent: true }"))
assert.ok(nextConfig.includes("{ source: '/basic-state', destination: '/basic', permanent: true }"))
const sitemap = read('../app/sitemap.ts')
assert.ok(sitemap.includes("'/premium',") && sitemap.includes("'/basic',") && !sitemap.includes('-state'))
assert.ok(read('../config/planLanding.ts').includes("slug: 'premium',"))

// 2. one money format: cards trim, bills keep cents
assert.equal(money(35), '$35')
assert.equal(money(35, { cents: true }), '$35.00')
assert.equal(money(2400, { cents: true }), '$2,400.00')
assert.equal(money(29.9, { cents: true }), '$29.90')
assert.equal(money(null, { cents: true }), '—')
assert.ok(read('../config/pricing.ts').includes("return money(amount, opts).replace(/^\\$/, '')"), 'formatPrice = money() without the $')
const subCalls = sub.match(/formatPrice\([^\n]*?\)/g) || []
assert.ok(subCalls.length > 10 && subCalls.every((c) => c.includes('{ cents: true }')), 'every subscription-page price has cents')
assert.ok(sub.includes('$0.00 charged today.'))
assert.ok(sub.includes('${formatPrice(upgradePreview.charged_today, { cents: true })} charged today'))
const team = read('../app/account/team/page.tsx')
assert.ok(!/money\((line\.amount|billView\.newPriceTotal)\)/.test(team))

// 3. list price only when it differs from what is billed
assert.ok(sub.includes('return l != null && Math.abs(l - premiumAfterTotal) > 0.004 ? l : null'))
assert.ok(/const premiumAfterTotal = [^\n]+\n\s+\?\? planTotal\('premium_state'/.test(sub), 'fallback belongs to the billed price, not the list price')

// 4. solid Cancel in the upgrade and Add Team Member dialogs
assert.ok(read('../app/globals.css').includes('.btn-solid-secondary {'))
assert.ok(sub.includes("setUpgradeNotice('') }} className=\"btn-solid-secondary flex-1\""))
assert.ok(/setShowInviteModal\(false\)\s+setError\(''\)\s+\}\}\s+className="btn-solid-secondary flex-1"/.test(team))

console.log('PASS walk-through 12/16')

// Round 2: Team step prices only the extra users; "users" not "seats";
// solid Keep / Cancel Subscription / Cancel on the plan row.
{
  const { firmExtraUsersHint } = await import('./planSwitch.ts')
  const f = { perUser: true as const, firstUsers: 3, trialDays: 30, monthly: { first: 40, additional: 30 }, annual: { first: 480, additional: 360 } }
  assert.equal(firmExtraUsersHint(1, 0, 'monthly', f), 'None')
  assert.equal(firmExtraUsersHint(1, 1, 'monthly', f), '1 × $40.00/mo')
  assert.equal(firmExtraUsersHint(2, 3, 'monthly', f), '1 × $40.00/mo + 2 × $30.00/mo')
  assert.equal(firmExtraUsersHint(4, 2, 'annual', f), '2 × $360.00/yr')
  const signup = read('../app/signup/page.tsx')
  assert.ok(!/seats to fill/i.test(signup) && signup.includes('firmExtraUsersHint(1 + teamMembers.length, additionalSeats, billingCycle, firmPricing)'))
  assert.ok(!/seat\(s\)|'You already pay for an open seat|Failed to (add|upgrade) seats/.test(team + read('./addUserQuote.ts')))
  assert.ok(!/className="text-sm text-gg-gray-400 hover:text-white"\s*>\s*Keep/.test(sub) && sub.includes('bg-red-600 hover:bg-red-500 text-white flex items-center gap-1 disabled:opacity-50'))
  console.log('PASS walk-through 12/16 round 2')
}
