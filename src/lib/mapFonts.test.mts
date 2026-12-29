// The map font server only has single fonts. For a list ("A,B") it answers with
// a web page, and the labels fall back to whatever font the device has.
// Run: node src/lib/mapFonts.test.mts
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const HAVE = ['Open Sans Regular', 'Open Sans Semibold', 'Open Sans Bold']
const files = execSync('git ls-files src', { encoding: 'utf8' }).split('\n').filter(f => /\.tsx?$/.test(f) && !/\.test\./.test(f))
let n = 0
for (const f of files) {
  for (const m of readFileSync(f, 'utf8').matchAll(/'text-font':\s*(?:\['literal',\s*)?\[([^\]]*)\]/g)) {
    n++
    assert.ok(HAVE.includes(m[1].trim().replace(/^'|'$/g, '')), `${f}: text-font [${m[1]}]`)
  }
}
assert.ok(n > 20, `only ${n} text-font found`)
console.log(`mapFonts: ${n} passed`)
