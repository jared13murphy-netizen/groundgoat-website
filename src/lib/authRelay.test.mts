// Run: node src/lib/authRelay.test.mts
// The website's own route for the sign-in steps (12/23).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  relayTarget, relayRequestHeaders, relayResponseHeaders, RELAY_PATHS, RELAY_PREFIX, RELAY_MAX_BODY,
} from './authRelay.ts'
import { SITE_API_PREFIX, siteUrl } from './apiReach.ts'

const H = (o: Record<string, string>) => ({ get: (k: string) => o[k.toLowerCase()] ?? null })

// ---- the allowed paths, each with its one method --------------------------
{
  assert.equal(SITE_API_PREFIX, RELAY_PREFIX)
  assert.equal(siteUrl('https://www.x', '/api/auth/login'), 'https://www.x/api/relay/auth/login')
  assert.equal(relayTarget(['auth', 'login'], 'POST'), '/api/auth/login')
  assert.equal(relayTarget(['auth', 'forgot-password'], 'post'), '/api/auth/forgot-password')
  assert.equal(relayTarget(['auth', 'reset-password', 'check'], 'GET'), '/api/auth/reset-password/check')
  assert.equal(relayTarget(['auth', 'me'], 'GET'), '/api/auth/me')
  assert.equal(relayTarget(['signup-events', 'anon'], 'POST'), '/api/signup-events/anon')
  for (const p of Object.keys(RELAY_PATHS)) assert.ok(relayTarget(p.split('/'), RELAY_PATHS[p]), p)
  // wrong method, other paths, tricks: refused
  assert.equal(relayTarget(['auth', 'login'], 'GET'), null)
  assert.equal(relayTarget(['auth', 'me'], 'POST'), null)
  for (const segs of [['auth', 'register'], ['admin', 'users'], ['auth', 'login', 'x'], ['auth', '..', 'admin'],
    ['auth', 'me%2F..'], ['listings'], [], ['auth', ''], ['auth', 'login?x=1']]) {
    assert.equal(relayTarget(segs, 'POST'), null, segs.join('/'))
    assert.equal(relayTarget(segs, 'GET'), null, segs.join('/'))
  }
  assert.equal(relayTarget(undefined, 'GET'), null)
  assert.equal(RELAY_MAX_BODY, 65536)
}

// ---- headers in: allowed ones + the forwarded-for exactly as nginx gave it ---
{
  const out = relayRequestHeaders(H({
    'content-type': 'application/json', authorization: 'Bearer t', 'user-agent': 'Mozilla/5.0',
    'x-gg-repeat': '1', cookie: 'session=secret', 'x-forwarded-for': '6.6.6.6, 44.1.2.3',
    'x-real-ip': '9.9.9.9', host: 'www.groundgoat.com', origin: 'https://evil.example',
  }))
  assert.deepEqual(out, {
    'content-type': 'application/json', authorization: 'Bearer t', 'user-agent': 'Mozilla/5.0',
    'x-gg-repeat': '1', 'x-forwarded-for': '6.6.6.6, 44.1.2.3',
  })
  // no forwarded-for given: none made up
  assert.equal(relayRequestHeaders(H({ 'content-type': 'application/json' }))['x-forwarded-for'], undefined)
}

// ---- headers out: never Set-Cookie, never cached -----------------------------
{
  const out = relayResponseHeaders(H({ 'content-type': 'application/json', 'set-cookie': 'a=b',
    'retry-after': '30', 'access-control-allow-origin': '*' }))
  assert.deepEqual(out, { 'cache-control': 'no-store', 'content-type': 'application/json', 'retry-after': '30' })
}

// ---- the route handler applies these rules -----------------------------------
{
  const r = readFileSync(new URL('../app/api/relay/[...path]/route.ts', import.meta.url), 'utf8')
  assert.match(r, /relayTarget\(ctx\.params\?\.path, req\.method\)/)
  assert.match(r, /headers: relayRequestHeaders\(req\.headers\)/)
  assert.match(r, /relayResponseHeaders\(up\.headers\)/)
  assert.match(r, /cache: 'no-store'/)
  assert.match(r, /credentials: 'omit'/)
  assert.match(r, /redirect: 'manual'/)
  assert.match(r, /export const dynamic = 'force-dynamic'/)
  assert.match(r, /RELAY_MAX_BODY/)
  assert.match(r, /plain\(504/)
  assert.doesNotMatch(r, /cookie/i)
}

console.log('authRelay: all passed')
