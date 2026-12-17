// home_state stored as "IA" or "Iowa" (12/17): one reader, and a signed-in
// person with no home state gives state + county, saved to the profile.
// Run: node src/lib/homeState1217.test.mts
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stateCode } from './listingSearch.ts'

for (const [v, want] of [['IA', 'IA'], ['ia', 'IA'], ['Iowa', 'IA'], ['iowa ', 'IA'], ['New York', 'NY'], ['', null], [null, null], ['Io', null]] as const)
  assert.equal(stateCode(v as string | null), want, String(v))

const SRC = fileURLToPath(new URL('..', import.meta.url))
const walk = (d: string, o: string[] = []) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p, o); else if (/\.tsx?$/.test(p) && !p.includes('.test.')) o.push(p) } return o }
// no reader assumes a 2-letter home_state any more
for (const f of walk(SRC)) {
  const s = readFileSync(f, 'utf8')
  assert.ok(!/home_state[^\n]{0,80}\/\^\[A-Za-z\]\{2\}\$\//.test(s) && !/\/\^\[A-Za-z\]\{2\}\$\/\.test\(hs\)/.test(s), f)
}
const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8')
assert.ok(read('app/account/subscription/page.tsx').includes('const home = homeStateCode(user?.home_state)'))
assert.ok(read('app/signup/page.tsx').includes('const hs = homeStateCode(me?.home_state)'))
const access = read('app/access/page.tsx')
assert.equal((access.match(/homeStateCode\(user\.home_state\)/g) || []).length, 3)
const su = read('app/signup/page.tsx')
assert.ok(su.includes("method: 'PATCH'") && su.includes('body: JSON.stringify({ home_state: getStateAbbreviation(pickedHomeState), home_county: pickedHomeCounty })'))
assert.ok(su.includes("if (!homeStateKnown && !pickedHomeCounty) return 'Please select your home county'"))
assert.ok(su.includes('if (nationwide && !homeStateKnown && !(await saveHomeToProfile())) return'))
console.log('homeState1217 ok')
