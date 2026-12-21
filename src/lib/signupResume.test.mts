// Run: node src/lib/signupResume.test.mts
// Sign-up code step survives a reload; verify link; code-screen funnel rows (12/21).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  saveResume, loadResume, clearResume, RESUME_KEY, RESUME_MAX_AGE_MS,
  inAppBrowser, deviceKind, codeScreenDetail, cleanCode,
} from './signupResume.ts'
import { funnelRequest } from './funnelEvent.ts'
import { magicLinkProblem } from './magicLinkProblem.ts'

const page = (p: string) => readFileSync(new URL(`../app/${p}`, import.meta.url), 'utf8')
const API = 'https://api.example'

function memStore() {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) },
    removeItem: (k: string) => { m.delete(k) }, m }
}

// ---- what the browser keeps ----------------------------------------------
{
  const s = memStore()
  saveResume({ email: ' Vera@Example.com ', resumeToken: 'rt-1', firstName: 'Vera', plan: 'premium_state' }, 1000, s)
  const raw = s.m.get(RESUME_KEY)!
  assert.ok(!/password/i.test(raw), 'never the password')
  const r = loadResume(2000, s)!
  assert.equal(r.email, 'vera@example.com')
  assert.equal(r.resumeToken, 'rt-1')
  assert.equal(r.plan, 'premium_state')
  // a day later it is forgotten (and removed)
  assert.equal(loadResume(1000 + RESUME_MAX_AGE_MS + 1, s), null)
  assert.equal(s.m.has(RESUME_KEY), false)
  // junk / half records are dropped, never crash
  s.m.set(RESUME_KEY, '{not json')
  assert.equal(loadResume(1, s), null)
  s.m.set(RESUME_KEY, JSON.stringify({ email: 'a@b.com', savedAt: 1 }))
  assert.equal(loadResume(1, s), null)
  // nothing saved without a token
  saveResume({ email: 'a@b.com', resumeToken: '', firstName: '', plan: null }, 1, s)
  assert.equal(s.m.has(RESUME_KEY), false)
  saveResume({ email: 'a@b.com', resumeToken: 't', firstName: '', plan: null }, 1, s)
  clearResume(s)
  assert.equal(s.m.has(RESUME_KEY), false)
  // storage that throws (private mode) is harmless
  const broken = { getItem() { throw new Error('x') }, setItem() { throw new Error('x') }, removeItem() { throw new Error('x') } }
  saveResume({ email: 'a@b.com', resumeToken: 't', firstName: '', plan: null }, 1, broken)
  assert.equal(loadResume(1, broken), null)
}

// ---- in-app browser label (never the raw User-Agent) ------------------------
{
  const chromeAndroid = 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
  const fbAndroid = 'Mozilla/5.0 (Linux; Android 14; SM-S928U Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.40.108;]'
  const igIphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0'
  const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
  const wvAndroid = 'Mozilla/5.0 (Linux; Android 14; SM-A156U; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36'
  const gsa = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/345.0.0 Mobile/15E148 Safari/604.1'
  assert.equal(inAppBrowser(chromeAndroid), null)
  assert.equal(inAppBrowser(safari), null)
  assert.equal(inAppBrowser(fbAndroid), 'facebook')
  assert.equal(inAppBrowser(igIphone), 'instagram')
  assert.equal(inAppBrowser(wvAndroid), 'webview')
  assert.equal(inAppBrowser(gsa), 'google_app')
  assert.equal(inAppBrowser(''), null)
  assert.equal(deviceKind(fbAndroid), 'android')
  assert.equal(deviceKind(safari), 'iphone')
  assert.equal(deviceKind('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'computer')
  assert.equal(codeScreenDetail(fbAndroid), 'android in-app facebook')
  assert.equal(codeScreenDetail(chromeAndroid), 'android')
  assert.ok(!codeScreenDetail(fbAndroid).includes('Mozilla'))
}

// ---- code typing / autofill -----------------------------------------------
assert.equal(cleanCode(' 482 913 '), '482913')
assert.equal(cleanCode('Your code: 4829135'), '482913')
assert.equal(cleanCode(''), '')

// ---- code-screen funnel rows go to the not-signed-in endpoint ---------------
{
  for (const ev of ['code_screen_shown', 'code_screen_resumed', 'code_resend_tapped', 'code_entered_wrong', 'code_screen_left']) {
    const r = funnelRequest(API, ev, { token: null, email: 'V@Example.com', resumeToken: 'rt', detail: 'android in-app facebook' })!
    assert.equal(r.url, `${API}/api/signup-events/anon`)
    assert.deepEqual(JSON.parse(r.init.body), { event: ev, platform: 'web', detail: 'android in-app facebook',
      email: 'v@example.com', resume_token: 'rt' })
    assert.equal(r.init.keepalive, true)   // code_screen_left is sent as the page goes away
  }
}

// ---- verify link words -----------------------------------------------------
{
  const used = magicLinkProblem('This magic link has already been used', false, true)
  assert.equal(used.toSignup, undefined)
  assert.match(used.body, /already verified/)
  const exp = magicLinkProblem('This magic link has expired', false, true)
  assert.equal(exp.toSignup, true)
  assert.equal(magicLinkProblem('Invalid magic link', false, true).toSignup, true)
  assert.equal(magicLinkProblem('network', false, true).retry, true)
  // ordinary links unchanged
  assert.equal(magicLinkProblem('This magic link has expired', false).toSignup, undefined)
}

// ---- the sign-up page wiring ----------------------------------------------
{
  const p = page('signup/page.tsx')
  assert.ok(p.includes('autoComplete="one-time-code"') && p.includes('inputMode="numeric"'), 'phones offer the code')
  assert.ok(p.includes('It can take a minute.') && p.includes('Check your spam or junk folder.'))
  assert.ok(p.includes('Use a different email') && p.includes('Resend code'))
  assert.ok(p.includes('/api/auth/resend-code') && p.includes('/api/auth/signup-status'))
  assert.ok(p.includes('loadResume()') && p.includes("client: 'web'"))
  for (const ev of ['code_screen_shown', 'code_screen_resumed', 'code_resend_tapped', 'code_entered_wrong', 'code_screen_left']) {
    assert.ok(p.includes(`'${ev}'`), `signup sends ${ev}`)
  }
  // a page back from a reload never sends an empty password
  assert.ok(p.includes('password: formData.password || undefined'))
  assert.ok(p.includes('admin_password: formData.password || undefined'))
  // the password is never put in browser storage
  assert.ok(!/saveResume\([^)]*password/.test(p))
  const ml = page('auth/magic-link/page.tsx')
  assert.ok(ml.includes("searchParams.get('k') === 'signup'") && ml.includes('data.new_account') && ml.includes('clearResume()'))
}

console.log('signupResume tests passed')
