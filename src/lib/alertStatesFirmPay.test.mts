// Run: node src/lib/alertStatesFirmPay.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseAlertStates, showAlertStatesEditor, alertStatesSummary, normalizeAlertStates, ALL_US_STATES } from './alertStates.ts'
import { firmPaymentProblem, firmPaymentProblemFromMe, firmPaymentText } from './firmPayment.ts'

// Alert states: the server's GET contract (main.py get_my_alert_states).
const names = { IA: 'Iowa', IL: 'Illinois', NE: 'Nebraska', KS: 'Kansas' }
const p = parseAlertStates({ states: ['il', 'IA', 'IA', 'zz9'], all_states: [{ abbrev: 'IA', name: 'Iowa' }, { abbrev: 'IL', name: 'Illinois' }], editable: true }, names)!
assert.deepEqual(p.states, ['IA', 'IL'])
assert.deepEqual(p.allStates.map((s) => s.abbrev), ['IL', 'IA'], 'sorted by name')
assert.equal(p.editable, true)
assert.equal(parseAlertStates({ states: ['IA'], editable: true })!.allStates.length, 50, 'falls back to the 50 states')
assert.equal(parseAlertStates(null), null)
assert.equal(parseAlertStates({ detail: 'x' }), null)
assert.equal(parseAlertStates({ states: ['IA'] })!.editable, false, 'editable only when the server says so')
// Shown only when the switch is ON and the plan is editable (firm/staff: editable false).
assert.equal(showAlertStatesEditor(p, true), true)
assert.equal(showAlertStatesEditor(p, false), false, 'switch OFF: page exactly as today')
assert.equal(showAlertStatesEditor({ ...p, editable: false }, true), false)
assert.equal(showAlertStatesEditor(null, true), false)
assert.equal(alertStatesSummary(['IA'], names), 'Iowa')
assert.equal(alertStatesSummary(['IA', 'IL'], names), 'Illinois and Iowa')
assert.equal(alertStatesSummary(['IA', 'IL', 'NE', 'KS'], names), 'Illinois, Iowa and 2 more')
assert.equal(alertStatesSummary(ALL_US_STATES), 'Every state')
assert.deepEqual(normalizeAlertStates('IA'), [])

const page = readFileSync(new URL('../app/account/notifications/page.tsx', import.meta.url), 'utf8')
assert.ok(page.includes('`${API_URL}/api/me/alert-states`'))
assert.ok(page.includes("method: 'PUT'") && page.includes('JSON.stringify({ states: draft })'))
assert.ok(page.includes('disabled={saving || draft.length === 0 || !changed}'), 'at least one state to save')
assert.ok(page.includes('showAlertStatesEditor(alertStates, planSwitch.ready && planSwitch.nationwide)'))
assert.ok(page.includes('if (!planSwitch.ready || !planSwitch.nationwide) { setAlertStates(null); return }'), 'no request when OFF')
assert.ok(!/border border-gg-pink text-gg-pink[^"]*alert/.test(page))

// Firm payment banner.
for (const s of ['past_due', 'unpaid', 'inactive', 'PAST_DUE']) assert.equal(firmPaymentProblem(s), true, s)
for (const s of ['active', 'trialing', null, undefined, 3, '']) assert.equal(firmPaymentProblem(s), false, String(s))
assert.equal(firmPaymentProblem('active', true), true, 'server flag wins')
assert.equal(firmPaymentProblemFromMe({ firm_billing_status: 'past_due', firm_payment_failed: true }), true)
assert.equal(firmPaymentProblemFromMe({ account_type: 'individual' }), false)
assert.equal(firmPaymentProblemFromMe(null), false)
assert.ok(firmPaymentText(true).startsWith('Your last payment did not go through.'))
// 12/21: firms may pay by bank, so the banner never says "card"
assert.doesNotMatch(firmPaymentText(true), /card/)
assert.doesNotMatch(firmPaymentText(false), /card/)
const team = readFileSync(new URL('../app/account/team/page.tsx', import.meta.url), 'utf8')
assert.ok(team.includes('firmPaymentProblem(data?.subscription_status, data?.payment_failed)') && team.includes('<FirmPaymentBanner isAdmin />'))
const acct = readFileSync(new URL('../app/account/page.tsx', import.meta.url), 'utf8')
assert.ok(acct.includes('firmPaymentProblemFromMe(user) && <FirmPaymentBanner'))
console.log('PASS alert states + firm payment')
