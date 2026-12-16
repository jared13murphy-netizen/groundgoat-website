// Run: node src/lib/safeRedirect.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { safeRedirect } from './safeRedirect.ts'

const FB = '/account/areas'
const hostile = [
  '//evil.example', '//evil.example/x', '/\\evil.example', '\\\\evil.example', '/\\/evil.example',
  'https://evil.example', 'http://evil.example/access', 'HTTPS://evil.example', 'javascript:alert(1)',
  'JavaScript:alert(1)', 'data:text/html,hi', 'evil.example', 'access',
  '%2F%2Fevil.example', '/%2F%2Fevil.example', '/%2Fevil.example', '/%5Cevil.example', '/%5C%5Cevil.example',
  '/tutorials@evil.example', '/@evil.example', '/x:y',
  ' /access', '/access ', '/\taccess', '\n//evil.example', '/\n/evil.example', '/\r\n/evil.example',
  '/%0A/evil.example', '/%09/evil.example', '/%00', ' //evil', '/ /evil',
  '', null, undefined, 42, {}, ['/access'],
]
for (const h of hostile) assert.equal(safeRedirect(h, FB), FB, `blocked: ${JSON.stringify(h)}`)
for (const ok of ['/access', '/access?focusLat=42.03&focusLng=-93.62', '/tutorials', '/account/subscription?addState=1', '/', '/access#x', '/go?open=tutorials&state=KS', '/access?q=a%20b'])
  assert.equal(safeRedirect(ok, FB), ok, `allowed: ${ok}`)

// Wiring: every query-string redirect on the site goes through it.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const magic = read('../app/auth/magic-link/page.tsx')
assert.ok(magic.includes("safeRedirect(searchParams.get('redirect'), '/account/areas')"))
assert.ok(!/router\.push\(searchParams/.test(magic))
const signin = read('../app/signin/page.tsx')
assert.ok(signin.includes("safeRedirect(searchParams.get('redirect'), '')"))
console.log('PASS safe redirect')
