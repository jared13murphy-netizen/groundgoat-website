// Privacy requests on the admin user page (12/28).
// Run: node src/lib/privacyRequests.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { privacyAccount, searchesLine, deleteWarning } from './privacyRequests.ts'

const acct = { user_id: 'u1', email: 'a@b.com', deleted: false, tracking_enabled: true, goat_searches: 3 }
assert.deepEqual(privacyAccount({ accounts: [{ ...acct, user_id: 'u0' }, acct] }, 'u1'),
  { user_id: 'u1', tracking_enabled: true, goat_searches: 3 })
for (const bad of [null, {}, { accounts: [] }, { accounts: [{ user_id: 'u1' }] }, { detail: 'Not Found' }]) {
  assert.equal(privacyAccount(bad, 'u1'), null)
}
assert.equal(searchesLine(0), 'No saved Goat Search questions.')
assert.equal(searchesLine(1), '1 saved Goat Search question.')
assert.ok(deleteWarning(3, 'a@b.com').includes('all 3') && deleteWarning(3, 'a@b.com').includes('a@b.com'))
assert.ok(deleteWarning(1, 'a@b.com').endsWith('This cannot be undone.'))

// The delete request is only reachable from the confirm step.
const src = readFileSync(new URL('../components/admin/PrivacyRequestControl.tsx', import.meta.url), 'utf8')
assert.equal(src.split('onClick={deleteSearches}').length, 2)
assert.ok(src.indexOf('onClick={deleteSearches}') > src.indexOf('{confirming ? ('))
assert.ok(src.indexOf('onClick={deleteSearches}') < src.indexOf(') : ('))
for (const p of ['lookup', 'opt-out', 'delete-goat-searches']) assert.ok(src.includes(`'${p}'`), p)
const page = readFileSync(new URL('../app/admin/users/[id]/page.tsx', import.meta.url), 'utf8')
assert.ok(page.includes('<PrivacyRequestControl'))
console.log('privacyRequests ok')
