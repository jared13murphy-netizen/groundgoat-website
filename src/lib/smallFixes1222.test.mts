// 12/22 small fixes: the cancel questionnaire clears the fixed top bar, and the
// footer updates box has a visible label tied to its input.
// Run: node src/lib/smallFixes1222.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const page = readFileSync(new URL('../app/feedback/cancel/page.tsx', import.meta.url), 'utf8')
const wrapper = page.match(/<div className="([^"]*min-h-screen[^"]*)">/)
assert.ok(wrapper, 'page wrapper found')
const classes = wrapper[1].split(/\s+/)
// the site's top bar is fixed and 96 px tall at phone width: top padding must be larger than pt-24 (96 px)
const pt = classes.find(c => /^pt-\d+$/.test(c))
assert.ok(pt && Number(pt.slice(3)) >= 28, `top padding clears the bar (${pt})`)
assert.ok(!classes.includes('p-6'), 'no all-sides p-6 that left the logo under the bar')
assert.ok(classes.includes('px-6') && classes.includes('pb-12'))

const footer = readFileSync(new URL('../components/Footer.tsx', import.meta.url), 'utf8')
assert.match(footer, /<label htmlFor="footer-updates-email"[^>]*>\s*Get Ground Goat updates by email\s*<\/label>/)
assert.match(footer, /id="footer-updates-email"\s+type="email"/)
assert.ok(!/subscription/i.test(footer.slice(footer.indexOf('footer-updates-email') - 200, footer.indexOf('footer-updates-email') + 400)),
  'the updates list is not called a subscription')
console.log('smallFixes1222: ok')

// Owner 12/28: the email-updates box shows on the home page footer only.
assert.match(footer, /const onHomePage = usePathname\(\) === '\/'/)
assert.match(footer, /\{onHomePage && <FooterSubscribeRow \/>\}/)
assert.equal((footer.match(/<FooterSubscribeRow \/>/g) || []).length, 1)
