import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { referralLabel, referralCountsLine } from './referralRows.ts'

assert.equal(referralLabel({ label: 'Free trial, ends Jan 5, 2027', status: 'trialing' }), 'Free trial, ends Jan 5, 2027')
assert.equal(referralLabel({ status: 'never_subscribed' }), 'never subscribed')   // older server
assert.equal(referralLabel({ label: null, status: 'trial_cancelled' }), 'trial cancelled')

assert.equal(referralCountsLine({ paid: 2, on_trial: 3, signed_up: 1 }), '2 paying · 3 on a free trial · 1 signed up, not subscribed')
assert.equal(referralCountsLine({ paid: 0, on_trial: 4, signed_up: 0 }), '0 paying · 4 on a free trial')
assert.equal(referralCountsLine(undefined), '')

// every screen that lists referred people prints the server's words
for (const f of ['../app/account/referrals/page.tsx', '../app/admin/referrals/page.tsx', '../components/admin/StaffCommissions.tsx']) {
  const src = readFileSync(new URL(f, import.meta.url), 'utf8')
  assert.ok(src.includes('referralCountsLine') || src.includes('on_trial'), `${f} shows free-trial counts`)
}
for (const f of ['../app/account/referrals/page.tsx', '../app/admin/referrals/page.tsx']) {
  const src = readFileSync(new URL(f, import.meta.url), 'utf8')
  assert.ok(src.includes('referralLabel('), `${f} prints the server label`)
  assert.ok(!src.includes("u.status.replace('_', ' ')"), `${f} no longer prints the raw status`)
}
console.log('referralRows ok')
