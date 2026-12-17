// Plan / marketing landing pages (owner 12/17): with the nationwide switch ON
// nothing says or implies the subscriber gets one state; the old URLs keep
// working exactly as they are (no redirect).
// Run: node src/lib/landingCopy1217.test.mts
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { planLandingContent } from '../config/planLanding.ts'
import { statePlanPriceNote } from './planSwitch.ts'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')
const ONE_STATE = /\byour state\b|\bfirst state\b|\bper state\b|each additional state|\badd a state\b|\bone state\b|choose your state|pick your state|\bup to \d+ states\b|\bstatewide\b/i

const strings = (v: unknown, out: string[] = []): string[] => {
  if (typeof v === 'string') out.push(v)
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out))
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => strings(x, out))
  return out
}

// /basic, /premium, /management-firm (and /basic-state, /premium-state): every
// string the page, its <title>, meta description and Open Graph tags use.
for (const plan of ['basic_state', 'premium_state', 'firm'] as const) {
  for (const firmPerUser of [false, true]) {
    const c = planLandingContent(plan, { nationwide: true, firmPerUser })
    const bad = strings(c).filter((s) => ONE_STATE.test(s))
    assert.deepEqual(bad, [], `${plan}: one-state wording with the switch ON`)
  }
}
// switch OFF is unchanged (still sells per state until the migration)
assert.ok(ONE_STATE.test(strings(planLandingContent('basic_state', { nationwide: false, firmPerUser: false })).join('\n')))
assert.equal(statePlanPriceNote(true, 'monthly', 2.5, 5), 'every U.S. state')

// Components: every one-state phrase sits on the switch-OFF side of a check.
const landing = read('../components/PlanLanding.tsx')
assert.ok(landing.includes('nationwide ? `${price.amount} a ${price.unit} for every U.S. state` : `${price.amount} a ${price.unit} for your first state`'))
const home = read('../components/HomePage.tsx')
assert.ok(home.includes("{nationwide ? 'Every U.S. state, every county' : 'Full state coverage (all counties)'}"))
assert.ok(home.includes("'Every plan covers every U.S. state and every county. No states to pick.'"))
assert.ok(/statePlanPriceNote\(nationwide,/.test(home))
assert.ok(read('../app/terms/page.tsx').includes('{sw.nationwide ? ('))
const su = read('../app/signup/page.tsx')
assert.ok(su.includes('? statePlanPriceNote(true, billingCycle, 0, MAX_STATES)\n                                : <>first state'))
// site-wide title / description / Open Graph
const layout = read('../app/layout.tsx')
assert.ok(!ONE_STATE.test(layout.slice(layout.indexOf('export const metadata'), layout.indexOf('export const metadata') + 1500)))

// One URL per plan page (owner 12/17 evening): the old -state URLs (social
// media, ads) permanently redirect to /basic and /premium; no duplicate page.
const nextCfg = readFileSync(new URL('../../next.config.js', import.meta.url), 'utf8')
for (const [old, page] of [['basic-state', 'basic'], ['premium-state', 'premium']]) {
  assert.ok(!existsSync(new URL(`../app/${old}/page.tsx`, import.meta.url)), `${old} is not a second page`)
  assert.ok(existsSync(new URL(`../app/${page}/page.tsx`, import.meta.url)), page)
  assert.ok(nextCfg.includes(`{ source: '/${old}', destination: '/${page}', permanent: true }`), `${old} redirects to ${page}`)
}
console.log('landingCopy1217 ok')
