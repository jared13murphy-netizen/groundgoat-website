// Privacy requests on the admin user page (12/28).
// Run: node src/lib/privacyRequests.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { privacyAccount, searchesLine, deleteDialog, deletedLine, toolMissing, privacyProblem, exportFileName } from './privacyRequests.ts'

const acct = { user_id: 'u1', email: 'a@b.com', deleted: false, tracking_enabled: true, goat_searches: 3 }
assert.deepEqual(privacyAccount({ accounts: [{ ...acct, user_id: 'u0' }, acct] }, 'u1'),
  { user_id: 'u1', tracking_enabled: true, goat_searches: 3 })
for (const bad of [null, {}, { accounts: [] }, { accounts: [{ user_id: 'u1' }] }, { detail: 'Not Found' }]) {
  assert.equal(privacyAccount(bad, 'u1'), null)
}
assert.equal(searchesLine(0), 'No saved Goat Search questions.')
assert.equal(searchesLine(1), '1 saved Goat Search question.')
assert.equal(searchesLine(1234), '1,234 saved Goat Search questions.')

// The dialog says what goes, for whom, and that it is final.
for (const kind of ['searches', 'all'] as const) {
  for (const n of [0, 1, 1234]) {
    const d = deleteDialog(kind, { ...acct, goat_searches: n }, 'a@b.com')
    assert.ok(d.what.includes('a@b.com') && d.what.endsWith('This cannot be undone.'), d.what)
    assert.ok(d.what.includes('Goat Search question'), d.what)
    assert.equal(d.what.includes('activity record'), kind === 'all')
    if (n === 1234) assert.ok(d.what.includes('all 1,234 '), d.what)
  }
}
assert.ok(deleteDialog('searches', acct, 'a@b.com').notes[0].includes('activity records stay'))
assert.ok(deleteDialog('all', acct, 'a@b.com').notes[1].includes('tracking is on'))
assert.ok(deleteDialog('all', { ...acct, tracking_enabled: false }, 'a@b.com').notes[1].includes('tracking is off'))

assert.equal(deletedLine('searches', { deleted: 1 }), 'Deleted 1 Goat Search question.')
assert.equal(deletedLine('all', { deleted_activity: 12345, deleted_goat_searches: 0 }), 'Deleted 12,345 activity records and 0 Goat Search questions.')

// Website live before the server: the route is missing, not the person.
assert.equal(toolMissing(404, 'Not Found'), true)
assert.equal(toolMissing(404, undefined), true)
assert.equal(toolMissing(404, 'User not found'), false)
assert.equal(toolMissing(403, 'Not Found'), false)
assert.ok(privacyProblem('lookup', 403, 'Ground Goat admin access required').includes('admins'))
assert.equal(privacyProblem('export', 404, 'User not found'), 'This account no longer exists.')
for (const tool of ['lookup', 'opt-out', 'delete', 'export'] as const) {
  for (const s of [null, 401, 403, 404, 500, 502, 503]) {
    assert.ok(!/try again|HTTP|undefined|missing|incomplete/i.test(privacyProblem(tool, s, undefined)), `${tool} ${s}`)
  }
}
assert.equal(exportFileName('Jane.Doe+x@Example.com', new Date(2026, 0, 5)), 'ground-goat-data-jane-doe-x-example-com-2026-01-05.json')
assert.equal(exportFileName(''), exportFileName('@'))

// The delete request is only reachable from the confirm dialog.
const src = readFileSync(new URL('../components/admin/PrivacyRequestControl.tsx', import.meta.url), 'utf8')
assert.equal(src.split('deleteNow(').length, 2)
assert.ok(src.indexOf('deleteNow(confirming)') > src.indexOf('{confirming && dialog && ('))
for (const p of ['lookup', 'opt-out', 'delete-goat-searches', 'delete-data', 'export']) assert.ok(src.includes(`'${p}'`), p)
assert.ok(src.includes('if (hidden) return null'))
const page = readFileSync(new URL('../app/admin/users/[id]/page.tsx', import.meta.url), 'utf8')
assert.ok(page.includes('<PrivacyRequestControl'))
console.log('privacyRequests ok')
