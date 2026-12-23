// The website's own route to our server for the sign-in steps (12/23):
// www.groundgoat.com/api/relay/<path> -> <API>/api/<path>, server to server.
//
// Why: a work network that blocks or drops api.groundgoat.com still lets the
// person reach www.groundgoat.com (they are looking at the sign-in page).
// lib/apiReach sends a sign-in step here when api.groundgoat.com gives no
// answer. It ships inside the website: no nginx or host change anywhere.
//
// Rules (pure, so node tests them directly; the route handler is
// src/app/api/relay/[...path]/route.ts):
//   - only the sign-in paths below, each with its one method; anything else 404
//   - the visitor's address: the X-Forwarded-For our nginx gave this request
//     (nginx appends the visitor last, so anything a caller wrote sits to its
//     left) is passed on UNCHANGED. Our server's limiter takes the rightmost
//     public address after setting aside exactly one hop: this website
//     server's own address (main._client_address_key, TRUSTED_RELAY_IPS).
//   - only Content-Type, Accept, Authorization, User-Agent and X-GG-Repeat go
//     on; never cookies. Only the status, Content-Type, Retry-After and the
//     body come back; never Set-Cookie. Nothing is cached.
//   - a request body is at most 64 KB; the upstream gets 15 s.

export const RELAY_PREFIX = '/api/relay'
export const RELAY_MAX_BODY = 64 * 1024
export const RELAY_TIMEOUT_MS = 15000

/** path (after /api/) -> its one method */
export const RELAY_PATHS: Readonly<Record<string, 'GET' | 'POST'>> = {
  'auth/login': 'POST',
  'auth/forgot-password': 'POST',
  'auth/reset-password': 'POST',
  'auth/reset-password/check': 'GET',
  'auth/send-code': 'POST',
  'auth/resend-code': 'POST',
  'auth/verify-code': 'POST',
  // read right after signing in (profile, plans), so a sign-in that came
  // this way can finish
  'auth/me': 'GET',
  'subscriptions/areas': 'GET',
  // the "a sign-in step needed this route / nothing answered" log row
  'signup-events/anon': 'POST',
}

const PASS_REQUEST_HEADERS = ['content-type', 'accept', 'authorization', 'user-agent', 'x-gg-repeat']
const PASS_RESPONSE_HEADERS = ['content-type', 'retry-after']

/** The backend path for a relay request, or null when not allowed. */
export function relayTarget(segments: string[] | undefined, method: string): string | null {
  if (!Array.isArray(segments) || !segments.length) return null
  if (segments.some(s => !s || s === '.' || s === '..' || /[^A-Za-z0-9_-]/.test(s))) return null
  const p = segments.join('/')
  const m = RELAY_PATHS[p]
  if (!m || m !== method.toUpperCase()) return null
  return `/api/${p}`
}

/** Headers to send on: the allowed ones, plus the visitor's forwarded-for
 *  exactly as our nginx gave it (never one the relay makes up). */
export function relayRequestHeaders(incoming: { get(name: string): string | null }): Record<string, string> {
  const out: Record<string, string> = {}
  for (const h of PASS_REQUEST_HEADERS) {
    const v = incoming.get(h)
    if (v) out[h] = v
  }
  const xff = incoming.get('x-forwarded-for')
  if (xff) out['x-forwarded-for'] = xff
  return out
}

export function relayResponseHeaders(upstream: { get(name: string): string | null }): Record<string, string> {
  const out: Record<string, string> = { 'cache-control': 'no-store' }
  for (const h of PASS_RESPONSE_HEADERS) {
    const v = upstream.get(h)
    if (v) out[h] = v
  }
  return out
}
