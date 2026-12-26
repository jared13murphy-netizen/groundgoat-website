/** Run with: node src/lib/confirmArm.test.mts */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { CONFIRM_ARM_MS, confirmArmed } from './confirmArm.ts'

let passed = 0
function test(name: string, fn: () => void) { fn(); passed++; console.log('PASS ', name) }

test('the red confirm ignores clicks for the first second', () => {
  assert.equal(CONFIRM_ARM_MS, 1000)
  const opened = 50_000
  assert.equal(confirmArmed(opened, opened), false, 'same instant (second click of a double-click)')
  assert.equal(confirmArmed(opened, opened + 250), false)
  assert.equal(confirmArmed(opened, opened + 999), false)
  assert.equal(confirmArmed(opened, opened + 1000), true)
  assert.equal(confirmArmed(opened, opened + 60_000), true)
})
test('no confirm open = not pressable', () => {
  assert.equal(confirmArmed(null, Date.now()), false)
})
test('subscription page: Keep sits last (where the first Cancel was); red button waits for confirmArmed', () => {
  const src = readFileSync(new URL('../app/account/subscription/page.tsx', import.meta.url), 'utf8')
  const start = src.indexOf('showRemoveConfirm === sub.id ? (')
  const block = src.slice(start, src.indexOf(') : (', start))
  const red = block.indexOf('handleRemoveState(sub.id)')
  const keep = block.indexOf('>\n                              Keep\n')
  assert.ok(red > 0 && keep > 0, 'both buttons found')
  assert.ok(keep > red, 'Keep comes after the red button, so it is at the right edge where "Cancel" was')
  assert.match(block, /disabled=\{removingId === sub\.id \|\| !removeArmed\}/)
  assert.match(block, /if \(!confirmArmed\(removeOpenedAt, Date\.now\(\)\)\) return/)
  assert.match(src, /setRemoveOpenedAt\(Date\.now\(\)\)/)
})
console.log(`\n${passed} passed`)
