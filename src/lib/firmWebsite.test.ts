/**
 * Firm website link + label (owner 12/13, Admin > Users). No test harness in
 * this repo: run with
 *   node src/lib/firmWebsite.test.ts
 */
import assert from 'node:assert/strict'
import { websiteHref, websiteLabel } from './firmWebsite.ts'

assert.equal(websiteHref('farmfirm.com'), 'https://farmfirm.com/')
assert.equal(websiteHref('https://www.farmfirm.com/about'), 'https://www.farmfirm.com/about')
assert.equal(websiteHref('http://farmfirm.com'), 'http://farmfirm.com/')
assert.equal(websiteHref('  '), '')
assert.equal(websiteHref(null), '')
assert.equal(websiteHref('javascript:alert(1)'), '')
assert.equal(websiteHref('not a site'), '')
assert.equal(websiteLabel('https://www.farmfirm.com/'), 'farmfirm.com')
assert.equal(websiteLabel('farmfirm.com'), 'farmfirm.com')
assert.equal(websiteLabel(undefined), '')
console.log('firmWebsite: all checks passed')
