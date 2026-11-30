import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { reportDecision, isPremiumRequired, isReportCall, REPORT_UPGRADE_PATH } from './reportGate.ts'

// Who runs reports
assert.equal(reportDecision({ account_type: 'individual', can_use_reports: false, allowed_states: ['IL'] }), 'upgrade', 'Basic State -> upgrade')
assert.equal(reportDecision({ account_type: 'individual', can_use_reports: true }), 'allow', 'Premium State -> allow')
assert.equal(reportDecision({ account_type: 'individual' }), 'upgrade', 'no flag on an individual -> upgrade')
for (const r of ['groundgoat_admin', 'groundgoat_sales', 'groundgoat_sales_manager', 'firm_admin', 'firm_user']) {
  assert.equal(reportDecision({ account_type: r, can_use_reports: false }), 'allow', `${r} always allowed`)
}
assert.equal(reportDecision(null), 'allow', 'unknown user: server decides')
assert.equal(reportDecision(undefined), 'allow')

// Server "premium required" 403
assert.ok(isPremiumRequired(403, { detail: { code: 'premium_required', message: 'x' } }))
assert.ok(isPremiumRequired(403, { code: 'premium_required' }))
assert.ok(isPremiumRequired(403, { detail: 'Reports are included with Premium State and firm plans. Upgrade to run reports.' }))
assert.ok(isPremiumRequired(403, { detail: 'Report access requires a Ground Goat staff, Management Firm, or Premium State subscription account' }))
assert.ok(!isPremiumRequired(403, { detail: 'Your firm subscription has ended' }))
assert.ok(!isPremiumRequired(401, { detail: { code: 'premium_required' } }))
assert.ok(!isPremiumRequired(403, null))

// Which calls count as report calls
const API = 'https://api.example.com'
assert.ok(isReportCall(`${API}/api/reports/jobs`, 'POST'))
assert.ok(!isReportCall(`${API}/api/reports/jobs`, 'GET'), 'background poll never redirects')
assert.ok(!isReportCall(`${API}/api/reports/jobs/abc`), 'status poll never redirects')
assert.ok(isReportCall(`${API}/api/reports/jobs/abc/download`))
assert.ok(isReportCall(`${API}/api/parcels/u1/report/pdf`, 'POST'))
assert.ok(isReportCall(`${API}/api/comparables/report/pdf`, 'post'))
assert.ok(isReportCall(`${API}/api/mapping/reports`, 'POST'))
assert.ok(!isReportCall(`${API}/api/admin/reports/summary`, 'POST'))
assert.ok(!isReportCall(`${API}/api/mobile/crash-report`, 'POST'))
assert.ok(!isReportCall(`${API}/api/listings/1`, 'POST'))

assert.equal(REPORT_UPGRADE_PATH, '/account/subscription?upgrade=premium')

// Wiring: the shared gate is what every entry point uses, and no report
// button is hidden for Basic any more.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
assert.ok(read('./fetchWithAuth.ts').includes('noteReportResponse('), 'fetchWithAuth feeds the gate')
assert.ok(read('./reportJobs.ts').includes('ensureReportAccess()'), 'report queue is gated')
assert.ok(read('./reportsPanel.ts').includes('guardReport()'), 'Reports panel is gated')
const access = read('../app/access/page.tsx')
assert.ok(!access.includes('canUseReportsFor(user)'), '/access no longer hides report buttons')
assert.ok((access.match(/guardReport\(user\)/g) || []).length >= 6, '/access gates add, Add All, Find Comps x2, saved report, panel')
for (const p of ['../components/map/LandDetailPanel.tsx', '../components/map/SavedTractPanel.tsx']) {
  assert.ok(!/canUseReports \|\| compMode/.test(read(p)) && !/onFindComparables && canUseReports/.test(read(p)), `${p} shows the buttons on every plan`)
}
console.log('PASS report gate')
