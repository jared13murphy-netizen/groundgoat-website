// Run: node src/lib/usPhone.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isUsPhone, usPhoneDigits } from './usPhone.ts'

for (const ok of ['(515) 234-5678', '515.234.5678', '1 515 234 5678', '+15152345678', '5152345678']) {
  assert.equal(usPhoneDigits(ok), '5152345678', ok)
}
// Same refusals as the server (schemas.normalize_us_phone).
for (const bad of ['', null, undefined, '515234567', '51523456789', '(055) 234-5678', '(155) 234-5678', '(515) 034-5678', '(515) 134-5678', '25152345678']) {
  assert.equal(isUsPhone(bad as string), false, String(bad))
}
const page = readFileSync(new URL('../app/signup/page.tsx', import.meta.url), 'utf8')
assert.ok(page.includes('if (!isUsPhone(formData.phone))'), 'sign-up step 1 uses the server rule')
assert.ok(page.includes('if (!isUsPhone(newMember.phone))'), 'team member phone uses the server rule')
assert.ok(!/phone\.replace\(\/\\D\/g, ''\)\.replace\(\/\^1\(\?=\\d\{10\}\$\)\/, ''\)\.length !== 10/.test(page), 'no looser phone check left')
console.log('usPhone ok')
