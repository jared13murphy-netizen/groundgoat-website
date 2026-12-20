// Free accounts (owner 12/17): admin control, Command Center numbers, and a
// customer side with no paywall, trial, price, renewal or billing prompt.
// Run: node src/lib/freeAccount.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  freeTier, freeAccountLine, hasAnyPlan, isFreeAccountRow, freeAccountMarker,
  freeAccountBlockedReason, freeAccountRequest, stillBilledLines,
  stillBilledIndex, stillBilledMarker, showStillBilled, stillBilledPlatforms,
} from './freeAccount.ts'
import { profileBadge } from './profileBadge.ts'

// still billed on load (fix 12/17): from GET /api/admin/free-accounts
const faList = { count: 2, free_accounts: [
  { user_id: 'u1', free_account: 'premium_state', free_account_active: true,
    still_billed: ['This user still has an active Apple subscription that will bill on January 17, 2027.'],
    paid_subscriptions: [{ platform: 'apple', bills_on: '2027-01-17', message: 'x' }] },
  { user_id: 'u2', free_account: 'basic_state', free_account_active: true, still_billed: [], paid_subscriptions: [] },
] }
const idx = stillBilledIndex(faList)
assert.deepEqual(idx.u1.still_billed_platforms, ['apple'])
assert.deepEqual(idx.u2, { still_billed: [], still_billed_platforms: [] })
assert.deepEqual(stillBilledIndex(null), {})
const u1 = { free_account: 'premium_state', free_account_active: true, ...idx.u1 }
assert.equal(showStillBilled(u1), true)
assert.equal(stillBilledMarker(u1), 'Still billed by Apple until cancelled')
assert.equal(stillBilledMarker({ ...u1, still_billed_platforms: ['apple', 'stripe'] }), 'Still billed by Apple and Stripe until cancelled')
assert.equal(stillBilledMarker({ ...u1, free_account_active: false }), null)      // ended: no warning
assert.equal(stillBilledMarker({ ...u1, free_account: null }), null)               // removed
assert.equal(stillBilledMarker({ free_account: 'basic_state', ...idx.u2 }), null)  // nothing renews
assert.deepEqual(stillBilledPlatforms({ paid_subscriptions: [{ platform: 'stripe' }, { platform: 'stripe' }, { platform: 'x' }] }), ['stripe'])

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8')

// helpers
assert.equal(freeTier({ free_account: 'premium_state' }), 'premium_state')
assert.equal(freeTier(null, { free_account: 'basic_state' }), 'basic_state')
assert.equal(freeTier({ free_account: null }, {}), null)
assert.equal(freeTier({ free_account: 'firm' }), null)
assert.equal(freeAccountLine('premium_state'), 'Free account — Premium, every state')
assert.equal(freeAccountLine('basic_state', 'January 17, 2027'), 'Free account — Basic, every state until January 17, 2027')
assert.equal(hasAnyPlan({ unlimited: false, areas: [], free_account: 'basic_state' }), true)
assert.equal(hasAnyPlan({ unlimited: false, areas: [] }, { free_account: 'premium_state' }), true)
assert.equal(hasAnyPlan({ unlimited: false, areas: [] }), false)
assert.equal(hasAnyPlan({ unlimited: false, areas: [{ status: 'trialing' }] }), true)
assert.equal(hasAnyPlan({ unlimited: true, areas: [] }), true)
assert.equal(isFreeAccountRow({ is_free_account: true, payment_source: 'none', monthly_price: null }), true)
assert.equal(isFreeAccountRow({ monthly_price: 4.99 }), false)
assert.equal(freeAccountMarker({ free_account: 'premium_state', free_account_active: true }), 'Free account — Premium')
assert.equal(freeAccountMarker({ free_account: 'basic_state', free_account_active: false }), 'Free account — Basic (ended)')
assert.equal(freeAccountMarker({ free_account: null }), null)
assert.ok(freeAccountBlockedReason('firm_user', false))
assert.ok(freeAccountBlockedReason('groundgoat_admin', false))
assert.ok(freeAccountBlockedReason('individual', true))
assert.equal(freeAccountBlockedReason('individual', false), null)
assert.deepEqual(freeAccountRequest('premium_state', '  partner ', ''), { body: { tier: 'premium_state', reason: 'partner' } })
assert.deepEqual(freeAccountRequest('basic_state', 'x', '2027-01-17'), { body: { tier: 'basic_state', reason: 'x', expires_at: '2027-01-17T23:59:59Z' } })
assert.ok('error' in freeAccountRequest('premium_state', '   ', ''))
assert.ok('error' in freeAccountRequest('firm', 'x', ''))
assert.deepEqual(stillBilledLines({ still_billed: ['This user still has an active Apple subscription that will bill on January 17, 2027.', '', 3] }),
  ['This user still has an active Apple subscription that will bill on January 17, 2027.'])
assert.deepEqual(stillBilledLines({}), [])

// badge: a free account shows its tier even with no rows
assert.equal(profileBadge({ account_type: 'individual', free_account: 'premium_state' }, []), 'Premium')
assert.equal(profileBadge({ account_type: 'individual', free_account: 'basic_state' }, [{ subscription_type: 'premium_state', status: 'active' }]), 'Premium')
assert.equal(profileBadge({ account_type: 'individual', free_account: 'basic_state' }, []), 'Basic')
assert.equal(profileBadge({ account_type: 'individual' }, []), 'No plan')

// admin wiring: same Manage Users screens, solid buttons, amber still-billed
const ctl = read('../components/admin/FreeAccountControl.tsx')
assert.ok(ctl.includes('/api/admin/users/${userId}/free-account'))
assert.ok(ctl.includes("method: 'PUT'") && ctl.includes("method: 'DELETE'"))
assert.ok(ctl.includes('Remove free account') && ctl.includes('Reason (required)') && ctl.includes('End date (optional'))
assert.ok(ctl.includes('btn-fill-pink') && ctl.includes('btn-fill-gray'))
assert.ok(ctl.includes("backgroundColor: '#F59E0B', color: '#111'"))
const list = read('../app/admin/users/page.tsx')
const detail = read('../app/admin/users/[id]/page.tsx')
assert.ok(list.includes('<FreeAccountControl') && detail.includes('<FreeAccountControl'))
assert.ok(list.includes('free-account-marker-'))
// once per row: the Plan column carries it, Type does not
assert.equal((list.match(/free-account-marker-/g) || []).length, 1)
assert.ok(list.indexOf('free-account-marker-') > list.indexOf('const getPlanCell'))
assert.ok(list.includes('free-account-still-billed-') && list.includes('/api/admin/free-accounts'))
assert.ok(detail.includes('/api/admin/free-accounts') && detail.includes('stillBilledIndex(fa)[found.id]'))
assert.ok(ctl.includes('showStillBilled(current)') && !ctl.includes('setStillBilled'))

// Command Center
const v7 = read('../components/admin/CommandCenterV7.tsx')
assert.ok(v7.includes("free: 'Free account'") && /PLAN_DOT[^}]*free:/.test(v7))
assert.ok(v7.includes('free.free_accounts_basic') && v7.includes('free.free_accounts_premium'))
// the free line wraps, never cut off (fix 12/17): its own block, outside the nowrap .v-cmp row
assert.ok(v7.includes('className="v-free" data-testid="v7-free-accounts"'))
assert.ok(/\.v-free\{[^}]*white-space:normal/.test(v7) && !/\.v-free\{[^}]*(ellipsis|nowrap)/.test(v7))
const cc = read('../app/admin/command-center/page.tsx')
assert.ok(cc.includes('people={peopleD}'))
assert.equal((cc.match(/d\.free_accounts_premium/g) || []).length, 2)

// customer side
const sub = read('../app/account/subscription/page.tsx')
const freeBlock = sub.slice(sub.indexOf('const free = freeTier(subscriptionData, user)'), sub.indexOf('// past_due is included here'))
assert.ok(freeBlock.includes('freeAccountLine(free, ends)'))
for (const bad of ['Manage Billing', 'Renews', 'formatPrice', 'monthly_price', '30 Days Free', 'trial'])
  assert.ok(!freeBlock.includes(bad), bad)
const acct = read('../app/account/page.tsx')
// the after-checkout plan check (12/20: confirmPlan) counts a free account as a plan
assert.ok(acct.includes('hasPlan: (a) => hasAnyPlan(a)'))
assert.ok(acct.includes("free ? 'Your free account'"))
assert.ok(read('../app/signin/page.tsx').includes('hasAnyPlan(subsData, userData)'))
assert.ok(read('../app/upgrade/page.tsx').includes("data?.free_account === 'premium_state'"))
assert.ok(read('../app/account/profile/page.tsx').includes('if (data?.free_account) return'))
assert.ok(read('../app/signup/page.tsx').includes("me?.free_account === 'premium_state') { router.replace('/account')"))
console.log('freeAccount ok')
