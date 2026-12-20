// Owner 12/17: Basic has every tract and parcel detail (owner, soil rating,
// tillable acres, crops), map layers and 3D in the app, and Goat Search.
// Premium is sold only on what is really Premium-only: the full map on the
// website, reports and comparable sales, Find Comps, Map It and Projects,
// notes with photos and PDFs, Mailings. Run: node src/lib/planWording1217.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')
const pricing = read('../config/pricing.ts')
const home = read('../components/HomePage.tsx')
const landing = read('../config/planLanding.ts')
const account = read('../app/account/page.tsx')
const sub = read('../app/account/subscription/page.tsx')

const PREMIUM = ['Everything in Basic', 'The full map on the website', 'Land Reports and comparable sales reports',
  'Find Comps', 'Map It and Projects', 'Notes, with photos and PDFs', 'Mailings']
const block = (src: string, from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)))

const premiumList = block(pricing, 'premium_state: {', '],')
assert.deepEqual([...premiumList.matchAll(/^\s+'([^']+)',$/gm)].map(m => m[1]), PREMIUM)
const basicList = block(pricing, 'basic_state: {', '],')
for (const s of ['Owner, soil rating, tillable acres and crops for every tract and parcel', 'Map layers and 3D in the app', 'Goat Search — AI land search in plain English'])
  assert.ok(basicList.includes(`'${s}'`), s)

const homePremium = block(home, '{/* Premium Plan - Featured */}', '</ul>')
for (const s of PREMIUM) assert.ok(homePremium.includes(s), 'home premium ' + s)
const homeBasic = block(home, 'Upcoming land sale alerts', '</ul>')
assert.ok(homeBasic.includes('Map layers and 3D in the app'))
assert.ok(homeBasic.includes('Owner, soil rating, tillable acres and crops for every tract and parcel'))

// nothing sells Basic's features as Premium-only any more
const premiumCopy = [homePremium, premiumList, block(landing, 'premium_state: {', 'firm: {'),
  account.slice(account.indexOf('Upgrade to Premium for'), account.indexOf('Upgrade to Premium for') + 400),
  sub.slice(sub.indexOf('Your plan has ended.'), sub.indexOf('Your plan has ended.') + 300)].join('\n')
for (const bad of ['Interactive map with soil', 'Advanced land analytics', 'Soils + tillable acres', 'Soil ratings, comparable sales',
  'plus soil ratings, tillable acres', 'Premium for soil ratings', 'comparable sales, soil ratings', "card: { title: 'Goat Search'"])
  assert.ok(!premiumCopy.includes(bad), bad)
assert.ok(landing.includes("subhead: 'Everything in Basic, plus the full map on the website, Land Reports, comparable sales, Map It and Mailings, so you can price any farm in seconds.'"))
// "Notes, with photos and PDFs" everywhere (same as the app and emails)
for (const f of ['../config/pricing.ts', '../components/HomePage.tsx'])
  assert.ok(read(f).includes('Notes, with photos and PDFs') && !read(f).includes('Notes with photos'), f)

// Sign-up never asks for states to subscribe to with the nationwide switch
// ON (owner 12/17); home state + home county are still required (step 1).
const su = read('../app/signup/page.tsx')
assert.ok(su.includes("if (!formData.homeState) return 'Please select your home state'"))
assert.ok(su.includes("if (!formData.homeCounty) return 'Please select your home county'"))
const step3 = su.slice(su.indexOf("{step === 3 && gate === 'ok' && selectedPlan !== 'firm' && ("))
assert.ok(step3.indexOf('{nationwide ? (') < step3.indexOf('Select Your States'))
assert.ok(su.includes('open={!nationwide && !!upsellFor}'))
// 12/20: no "Confirm your plan" step. The plan step goes straight to checkout
// when the home state is known; "Select States" only with the switch off.
assert.ok(su.includes("const skipConfirm = nationwide && selectedPlan !== 'firm' && homeStateKnown"))
assert.ok(/: !nationwide\s*\? 'Select States'\s*: !skipConfirmLook\s*\? 'Continue'\s*: tc\.button/.test(su))
assert.ok(/if \(skipConfirm\) \{[\s\S]{0,260}setStep\(4\)\s*await handleRegistration\(\)/.test(su))
assert.ok(!su.includes('Confirm your plan'))
assert.ok(su.includes('{skipConfirmLook && promoBox}'))
assert.ok(read('../app/admin/users/page.tsx').includes("? 'Every state'"))
console.log('planWording1217 ok')
