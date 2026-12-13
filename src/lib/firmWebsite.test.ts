/**
 * Firm website link + label (owner 12/13, Admin > Users). No test harness in
 * this repo: run with
 *   node src/lib/firmWebsite.test.ts
 */
import assert from 'node:assert/strict'
import { websiteHref, websiteLabel, firmWebsiteProblem, firmPhoneProblem, phoneLabel } from './firmWebsite.ts'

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
for (const ok of ['yourfirm.com', 'www.yourfirm.com', 'http://yourfirm.com', 'https://yourfirm.com',
  'HTTPS://WWW.YourFirm.com/farm/', 'bank-with-bos.com']) assert.equal(firmWebsiteProblem(ok), null, ok)
for (const bad of ['', '   ', 'yourfirm', 'your firm.com', 'bob@yourfirm.com', 'yourfirm.c', 'yourfirm.123',
  'ftp://yourfirm.com', 'javascript:alert(1)', 'yourfirm.com:8080', null]) assert.ok(firmWebsiteProblem(bad), String(bad))
assert.match(firmWebsiteProblem('bob@yourfirm.com') || '', /e-mail/)
for (const ok of ['(217) 555-0142', '217.555.0142', '1 217 555 0142', '+1 (217) 555-0142']) assert.equal(firmPhoneProblem(ok), null, ok)
for (const bad of ['', '555-0142', '(017) 555-0142', '(217) 155-0142', 'phone', '22175550142']) assert.ok(firmPhoneProblem(bad), bad)
assert.equal(phoneLabel('+12175550142'), '(217) 555-0142')
console.log('firmWebsite: all checks passed')
