// Website map gate (CONTRACT §2.2, W1) for every /me shape the site can see:
// an older server (no nationwide_plan), a newer server with the switch OFF,
// and a newer server with the switch ON. Run: node src/lib/accessGate.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  getAllowedStates, isRestrictedIndividual, isAppOnlySubscriber, isAllowedForExplore, isNationwidePlan, canUseLayersAndPlaces,
  tutorialsBackHref, tutorialsRedirect, ALLOWED_ROLES,
} from './accessGate.ts'

type Me = Record<string, unknown>
const premium = (extra: Me = {}): Me => ({
  account_type: 'individual', can_use_web_map: true, can_use_reports: true, can_use_layers: true,
  allowed_states: ['IL', 'IA'], report_states: ['IL', 'IA'], ...extra,
})
const basic = (extra: Me = {}): Me => ({
  account_type: 'individual', can_use_web_map: false, can_use_reports: false, can_use_layers: false,
  allowed_states: ['IL'], report_states: [], ...extra,
})

// Each case: [name, /me payload, admitted to the map, app-only, allowed states]
const cases: [string, Me, boolean, boolean, string[] | null][] = [
  // older server: no nationwide_plan field
  ['old server Premium', premium(), true, false, ['IL', 'IA']],
  ['old server Basic', basic(), false, true, ['IL']],
  ['old server Premium, no can_use_web_map field (older still)', premium({ can_use_web_map: undefined }), true, false, ['IL', 'IA']],
  ['old server individual with no plan', { account_type: 'individual', allowed_states: [] }, false, false, []],
  // newer server, switch OFF: nationwide_plan false = today
  ['switch OFF Premium', premium({ nationwide_plan: false }), true, false, ['IL', 'IA']],
  ['switch OFF Basic', basic({ nationwide_plan: false }), false, true, ['IL']],
  ['switch OFF no plan', { account_type: 'individual', allowed_states: [], nationwide_plan: false }, false, false, []],
  // newer server, switch ON: every state; allowed_states still lists the row states for older tabs
  ['switch ON Premium', premium({ nationwide_plan: true, allowed_states: ['IL'], report_states: null }), true, false, null],
  ['switch ON Premium, empty legacy list', premium({ nationwide_plan: true, allowed_states: [] }), true, false, null],
  ['switch ON Basic', basic({ nationwide_plan: true }), false, true, null],
  ['switch ON Basic, empty legacy list', basic({ nationwide_plan: true, allowed_states: [] }), false, true, null],
  // ON needs the server's yes to the website map outright
  ['switch ON, web map flag missing', premium({ nationwide_plan: true, can_use_web_map: undefined }), false, false, null],
  // legacy state/county holder stays limited with the switch ON (CONTRACT Q8): server sends false
  ['switch ON legacy state plan', premium({ nationwide_plan: false, allowed_states: ['NE'] }), true, false, ['NE']],
  // signed out / failed /me
  ['no user', {}, false, false, null],
]
for (const [name, me, admitted, appOnly, states] of cases) {
  assert.equal(isAllowedForExplore(me), admitted, `${name}: admitted`)
  assert.equal(isRestrictedIndividual(me), admitted, `${name}: individual map`)
  assert.equal(isAppOnlySubscriber(me), appOnly, `${name}: app-only`)
  assert.deepEqual(getAllowedStates(me), states, `${name}: allowed states`)
}
assert.equal(isAllowedForExplore(null), false)
assert.equal(getAllowedStates(undefined), null)

// Staff and firms: always, every state, with the switch OFF or ON.
for (const role of ALLOWED_ROLES) {
  for (const nationwide_plan of [undefined, false, true]) {
    const me = { account_type: role, allowed_states: null, can_use_web_map: true, nationwide_plan }
    assert.equal(isAllowedForExplore(me), true, `${role} ${nationwide_plan}`)
    assert.equal(isRestrictedIndividual(me), false)
    assert.equal(getAllowedStates(me), null)
  }
}
assert.equal(isNationwidePlan({ nationwide_plan: true }), true)
assert.equal(isNationwidePlan({ nationwide_plan: 'true' }), false, 'only a real true')
assert.equal(isNationwidePlan(null), false)

// Layers and Places: every paying subscriber (owner 12/28), nobody else. The
// flags are what GET /api/auth/me sends for each kind of account.
const firm = (account_type: string, paid: boolean): Me => ({ account_type, allowed_states: null, can_use_layers: paid, can_use_reports: paid })
const places: [string, Me | null | undefined, boolean][] = [
  ['Basic', basic({ nationwide_plan: true, can_use_layers: true }), true],
  ['Basic trial', basic({ nationwide_plan: true, can_use_layers: true, subscription_status: 'trialing' }), true],
  ['Premium', premium({ nationwide_plan: true }), true],
  ['Premium trial', premium({ nationwide_plan: true, subscription_status: 'trialing' }), true],
  ['firm user', firm('firm_user', true), true],
  ['firm admin', firm('firm_admin', true), true],
  ['sales', firm('groundgoat_sales', true), true],
  ['admin, older server', { account_type: 'groundgoat_admin' }, true],
  ['expired Basic', basic({ allowed_states: [] }), false],
  ['expired Premium', premium({ can_use_web_map: false, can_use_reports: false, can_use_layers: false, allowed_states: [] }), false],
  ['expired firm user', firm('firm_user', false), false],
  ['expired firm admin', firm('firm_admin', false), false],
  ['signed out', null, false], ['no answer', undefined, false], ['empty answer', {}, false],
]
for (const [name, me, yes] of places) assert.equal(canUseLayersAndPlaces(me), yes, `places: ${name}`)
// Not a bug: Basic has Places, but sees it only in the app. By plan, Basic has no website map (owner 10/5).
const basicNow = basic({ nationwide_plan: true, can_use_layers: true })
assert.equal(isAllowedForExplore(basicNow), false)
assert.equal(isAppOnlySubscriber(basicNow), true)

// /tutorials Back (CONTRACT §8) and the sign-in return.
assert.equal(tutorialsBackHref(premium()), '/access')
assert.equal(tutorialsBackHref(basic({ nationwide_plan: true })), '/account')
assert.equal(tutorialsBackHref({ account_type: 'firm_user' }), '/access')
assert.equal(tutorialsBackHref(null), '/account')
assert.equal(tutorialsRedirect('/tutorials'), '/tutorials')
assert.equal(tutorialsRedirect('/tutorials?x=1'), '/tutorials?x=1')
assert.equal(tutorialsRedirect('/tutorialsX'), null)
assert.equal(tutorialsRedirect('https://evil.example/tutorials'), null)
assert.equal(tutorialsRedirect('/access'), null)
assert.equal(tutorialsRedirect(null), null)

// Wiring: sign-in honours /tutorials before the role branches; the
// tutorials page uses the shared Back rule; /go passes `open` to the app.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const signin = read('../app/signin/page.tsx')
// 12/20: the role branches moved into lib/signinRoute signinLanding, whose
// FIRST rule is tutorials (unit-tested in signupAudit1220.test.mts).
const route = read('./signinRoute.ts')
const body = route.slice(route.indexOf('export function signinLanding'))
assert.ok(signin.includes('tutorialsDest,') && signin.includes('signinLanding({'), 'sign-in passes tutorials to the landing rule')
assert.ok(body.indexOf('if (i.tutorialsDest)') > 0 && body.indexOf('if (i.tutorialsDest)') < body.indexOf('STAFF_OR_FIRM.includes'), 'tutorials first')
assert.ok(read('../app/tutorials/page.tsx').includes('tutorialsBackHref('))
const go = read('../app/go/page.tsx')
assert.ok(go.includes("'area', 'open']"), '/go passes open= into the app link')
assert.ok(go.includes("searchParams.get('open') === 'tutorials'"))
assert.ok(read('./stateAccess.ts').includes("from './accessGate'"), 'one gate for every page')
console.log('PASS access gate')
