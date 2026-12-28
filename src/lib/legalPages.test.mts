// Terms of Service + Privacy Policy (12/28 update). Fails until
// LEGAL_LAST_UPDATED in legalDate.ts is the release date.
// Run: node src/lib/legalPages.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = (page: string) => readFileSync(new URL(`../app/${page}/page.tsx`, import.meta.url), 'utf8')
// The words a visitor reads: the JSX from the <h1> on, without tags.
const words = (page: string) => src(page).slice(src(page).indexOf('<h1'))
  .replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&gt;/g, '>')
  .replace(/\s+/g, ' ').replace(/ ([.,;])/g, '$1')
const terms = words('terms')
const privacy = words('privacy')
const has = (text: string, sentence: string) => assert.ok(text.includes(sentence), `missing: ${sentence}`)

// free-trial rule
has(terms, 'Every new subscriber, including a Management Firm, gets a 30-day free trial, limited to one free trial per person.')
has(terms, 'If you cancel during the free trial, you keep access until the 30 days end and you are never charged')
has(terms, 'you keep access until the end of the period you already paid for and you are not charged again.')
// AI paragraph (and the old, inaccurate one is gone)
has(privacy, 'Goat Search uses artificial intelligence.')
has(privacy, 'we send the question to an AI service provider to produce your answer')
assert.ok(!privacy.includes('We do not use your personal information, your usage activity'))
// activity sections, retention, opt-out email subject
has(terms, '7. Your Activity Data')
has(terms, '8. Advertising and Sponsored Content')
has(privacy, 'Activity in Ground Goat, linked to your account')
has(privacy, 'Trends and Grouped Information We combine activity from many users')
has(privacy, 'your Goat Search questions and answers, which we keep unless you ask us to delete them')
has(privacy, 'with the subject "Do Not Use My Activity" from the email address on your account')
assert.ok(src('privacy').includes('mailto:info@groundgoat.com?subject=Do%20Not%20Use%20My%20Activity'))
has(privacy, 'Residents of Other States.')

// /delete-account says the same as the Privacy Policy's Data Retention.
const del = words('delete-account')
assert.ok(!/Goat Search history/.test(del), 'delete-account: Goat Search is kept, not deleted')
has(del, 'Your activity records and app crash reports tied to your account')
has(del, 'Hourly counts of the features you used are removed after about 60 days.')
has(del, 'Your Goat Search questions and answers are kept unless you ask us to delete them. To ask, email info@groundgoat.com.')

const FINGERPRINT = 'We also keep a scrambled, non-readable fingerprint of the email address of a deleted account so that a free trial cannot be claimed more than once; it cannot be turned back into your email address.'
has(privacy, FINGERPRINT)
has(del, FINGERPRINT)

// The delete buttons do not promise that everything goes.
for (const page of ['account', 'account/profile']) {
  assert.ok(!/delete all your data|all associated data/.test(src(page)), page)
  has(src(page), 'Your Goat Search questions are kept unless you email info@groundgoat.com and ask us to delete them.')
}

// Terms sections run 1 to 18 in order; the one cross-reference is still right.
const heads = [...src('terms').matchAll(/<h2[^>]*>(\d+)\. ([^<]+)<\/h2>/g)]
assert.deepEqual(heads.map((h) => Number(h[1])), Array.from({ length: 18 }, (_, i) => i + 1))
const title = (n: number) => heads[n - 1][2]
assert.equal(title(4), 'Account Use Is Personal')
assert.equal(title(5), 'Prohibited Uses of Ground Goat Data')
assert.equal(title(10), 'Subscription and Billing')
assert.equal(title(16), 'Modifications')
assert.deepEqual(terms.match(/\bSections? \d+(?: and \d+)?/g), ['Sections 4 and 5'])

// Basic and Premium prices come from the server's answer, as in the app.
const { readPlanPrices } = await import('./planSwitch.ts')
assert.deepEqual(readPlanPrices({ basic_state: { monthly: { price: 5.99 }, annual: { first_state: 71.99 } }, premium_state: { monthly: {} } }),
  { basic_state: { monthly: 5.99, annual: 71.99 } })
assert.ok(src('terms').includes('sw.planPrices?.basic_state') && src('terms').includes('sw.planPrices?.premium_state'))

// No blanks left, and both pages show the one release date.
for (const [name, text] of [['terms', terms], ['privacy', privacy], ['delete-account', del]] as const) {
  assert.ok(!/\[|_{4}|\bTBD\b/.test(text), `${name}: a placeholder is left in the text`)
  assert.ok(text.includes('Last Updated: {LEGAL_LAST_UPDATED}'), `${name}: uses the shared date`)
}
const { LEGAL_LAST_UPDATED, isLegalDate } = await import('./legalDate.ts')   // throws until the date is set
assert.ok(isLegalDate(LEGAL_LAST_UPDATED))
for (const bad of ['SET_ON_RELEASE_DAY', '', '____________', 'TBD', '[publish date]', 'February 30, 2027', '1/5/2027']) assert.ok(!isLegalDate(bad), bad)
console.log('PASS legal pages')
