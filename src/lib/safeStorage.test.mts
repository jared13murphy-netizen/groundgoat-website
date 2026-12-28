// Run: node src/lib/safeStorage.test.mts
// Full or blocked browser storage never takes a page down (12/28).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { safeStorage } from './safeStorage.ts'

const g = globalThis as any
const m = new Map<string, string>()
const working = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) },
  removeItem: (k: string) => { m.delete(k) } }

// no window (server render)
assert.equal(safeStorage.get('a'), null)
safeStorage.set('a', '1'); safeStorage.remove('a')

// working storage: exactly localStorage
g.window = { localStorage: working }
safeStorage.set('a', '1')
assert.equal(m.get('a'), '1')
assert.equal(safeStorage.get('a'), '1')
safeStorage.set('empty', '')
assert.equal(safeStorage.get('empty'), '')
safeStorage.remove('a')
assert.equal(safeStorage.get('a'), null)

// writes refused (QuotaExceededError): reads still answer
m.set('kept', 'yes')
g.window = { localStorage: { ...working, setItem() { throw new Error('QuotaExceededError') } } }
safeStorage.set('kept', 'no')
assert.equal(safeStorage.get('kept'), 'yes')

// everything blocked: touching window.localStorage itself throws (SecurityError)
g.window = { get localStorage() { throw new Error('SecurityError') } }
safeStorage.set('a', '1'); safeStorage.remove('a')
assert.equal(safeStorage.get('a'), null)

// no bare localStorage call left where a page load runs it
for (const p of ['app/signup/page.tsx', 'components/Navigation.tsx', 'components/ReportJobsIndicator.tsx',
  'components/HomePage.tsx', 'components/portal/PortalNavBar.tsx', 'app/access/page.tsx', 'app/upgrade/page.tsx',
  'app/account/subscription/page.tsx', 'app/auth/magic-link/page.tsx', 'lib/fetchWithAuth.ts']) {
  const bare = readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').split('\n')
    .filter(l => /localStorage\.\w+Item\(/.test(l) && !/\btry \{.*catch/.test(l))
  assert.deepEqual(bare, [], `${p} uses safeStorage`)
}

const account = readFileSync(new URL('../app/account/page.tsx', import.meta.url), 'utf8')
assert.ok(account.includes("const token = safeStorage.get('auth_token')") && account.includes("safeStorage.get('user')"))

console.log('safeStorage tests passed')
