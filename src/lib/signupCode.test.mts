// Run: node src/lib/signupCode.test.mts
// The code screen (12/30): correct a mistyped or undeliverable address in
// place, suggest common typos, never "try again".
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { openPage, newBrowser, type Server } from './pageHarness.mts'
import { emailSuggestion } from './emailTypo.ts'
import { saveResume, loadResume, sentAtFrom, resendWaitSeconds } from './signupResume.ts'

assert.equal(emailSuggestion('Vera@Gmial.com '), 'vera@gmail.com')
assert.equal(emailSuggestion('a@hotmail.con'), 'a@hotmail.com')
for (const ok of ['a@gmail.com', 'a@ymail.com', 'a@mail.com', 'a@farm.co', 'a@b@gmial.com', 'gmial.com', '']) assert.equal(emailSuggestion(ok), null, ok)

const SITE = 'https://www.example.test'
const stubs = { '@/hooks/usePlanSwitch': { usePlanSwitch: () => ({ nationwide: true, firm: { perUser: false, annualBase: 799.99, annualPerAdditionalUser: 100, includedUsers: 3, maxUsers: 10, trialDays: 30 }, planLabels: {}, ready: true, known: true, reload: async () => true }) } }

async function codeScreen(server: Server) {
  const b = newBrowser()
  saveResume({ email: 'vera@gmial.com', resumeToken: 'rt-1', firstName: 'Vera', plan: null }, Date.now(), b.local, b.tab)
  return { b, p: await openPage('app/signup/page.tsx', `${SITE}/signup`, b, server, stubs) }
}
const moved: Server = (path, x) => path === '/api/auth/resend-code' ? { body: { email: x.new_email, resume_token: 'rt-1' } }
  : { body: { status: 'waiting' } }

// the reloaded page (no password): a suggestion, one press, the new address
{
  const { b, p } = await codeScreen(moved)
  assert.ok(p.text().includes('It can take a minute.') && p.text().includes('Check your spam or junk folder.'))
  await p.press('Did you mean vera@gmail.com?')
  assert.deepEqual(p.calls.find(c => c.path === '/api/auth/resend-code')!.body, { email: 'vera@gmial.com', resume_token: 'rt-1', new_email: 'vera@gmail.com' })
  assert.ok(p.text().includes('Sent to vera@gmail.com'), p.text())
  assert.ok(b.local.m.get('gg_signup_code_step')!.includes('vera@gmail.com'))
  p.close()
}
// typed by hand
{
  const { p } = await codeScreen(moved)
  await p.press('Use a different email')
  await p.type('signup-new-email', 'vera@farm.example')
  await p.press('Send code to this address')
  assert.ok(p.text().includes('Sent to vera@farm.example') && !p.all().some(e => e.p.id === 'signup-new-email'))
  p.close()
}
// the mail service could not deliver: said plainly, the field already open
{
  const { p } = await codeScreen((path) => path === '/api/auth/signup-status' ? { body: { status: 'waiting', undeliverable: true } } : { body: {} })
  assert.ok(p.text().includes('could not receive our email'), p.text())
  assert.ok(p.all().some(e => e.p.id === 'signup-new-email'))
  p.close()
}
// a server that did not move the sign-up is never reported as moved
{
  const { p } = await codeScreen((path) => path === '/api/auth/signup-status' ? { body: { status: 'waiting' } } : { body: { resume_token: 'rt-1' } })
  await p.press('Did you mean vera@gmail.com?')
  assert.ok(p.text().includes('The address was not changed.') && p.text().includes('Sent to vera@gmial.com'))
  p.close()
}
// ---- Resend opens 60 s after the last send, also after a reload ----
assert.deepEqual([0, 1000, 59001, 60000].map(ms => resendWaitSeconds(1e12, 1e12 + ms)), [60, 59, 1, 0])
assert.equal(resendWaitSeconds(null), 0)
assert.equal(sentAtFrom(undefined, 1e12), 1e12)          // an older server says nothing
assert.equal(sentAtFrom(20, 1e12), 1e12 - 40000)
{
  const b = newBrowser()
  saveResume({ email: 'vera@example.com', resumeToken: 'rt-1', firstName: 'Vera', plan: null, sentAt: Date.now() - 20000 }, Date.now(), b.local, b.tab)
  const server: Server = (path) => path === '/api/auth/resend-code' ? { body: { resume_token: 'rt-1', resend_in: 30 } } : { body: { status: 'waiting' } }
  const p = await openPage('app/signup/page.tsx', `${SITE}/signup`, b, server, stubs)
  assert.match(p.text(), /Resend code in (40|39)s/)
  assert.ok(!p.all().some(e => e.p['data-testid'] === 'resend-code'))
  p.close()
  b.now = 45000                                             // reloaded after the wait
  const q = await openPage('app/signup/page.tsx', `${SITE}/signup`, b, server, stubs)
  await q.press('Resend code')
  assert.match(q.text(), /Resend code in (30|29)s/, 'the server\'s count wins')
  assert.ok(Math.abs(resendWaitSeconds(loadResume(Date.now(), b.local, b.tab)!.sentAt) - 30) <= 1)
  q.close()
}

const page = readFileSync(new URL('../app/signup/page.tsx', import.meta.url), 'utf8')
assert.ok(!/try (it )?again/i.test(page))
console.log('signupCode ok')
process.exit(0)
