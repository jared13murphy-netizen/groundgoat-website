/**
 * Campaign short links. Run with:
 *   node src/lib/campaignLinks.test.ts
 */
import assert from 'node:assert/strict'
import { sourceFromReferrer, shortLinkTarget, isShortLink } from './campaignLinks.ts'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('referrer host maps to the social site', () => {
  assert.equal(sourceFromReferrer('https://www.facebook.com/'), 'facebook')
  assert.equal(sourceFromReferrer('https://m.facebook.com/story.php'), 'facebook')
  assert.equal(sourceFromReferrer('https://l.facebook.com/l.php?u=x'), 'facebook')
  assert.equal(sourceFromReferrer('https://fb.com/'), 'facebook')
  assert.equal(sourceFromReferrer('https://www.instagram.com/'), 'instagram')
  assert.equal(sourceFromReferrer('https://l.instagram.com/'), 'instagram')
  assert.equal(sourceFromReferrer('https://t.co/abc'), 'x')
  assert.equal(sourceFromReferrer('https://x.com/groundgoat'), 'x')
  assert.equal(sourceFromReferrer('https://twitter.com/'), 'x')
  assert.equal(sourceFromReferrer('https://mobile.twitter.com/'), 'x')
  assert.equal(sourceFromReferrer('https://www.linkedin.com/feed'), 'linkedin')
  assert.equal(sourceFromReferrer('https://lnkd.in/abc'), 'linkedin')
  assert.equal(sourceFromReferrer('https://www.youtube.com/watch?v=1'), 'youtube')
  assert.equal(sourceFromReferrer('https://m.youtube.com/'), 'youtube')
  assert.equal(sourceFromReferrer('https://www.tiktok.com/@x'), 'tiktok')
})

test('empty or unknown referrer is "social"', () => {
  assert.equal(sourceFromReferrer(''), 'social')
  assert.equal(sourceFromReferrer('not a url'), 'social')
  assert.equal(sourceFromReferrer('https://www.google.com/'), 'social')
  assert.equal(sourceFromReferrer('https://notfacebook.com/'), 'social')
  assert.equal(sourceFromReferrer('https://box.com/'), 'social')
  assert.equal(sourceFromReferrer('https://www.groundgoat.com/'), 'social')
})

test('/agents goes to /premium with the agents campaign', () => {
  assert.equal(shortLinkTarget('/agents', '', 'https://l.facebook.com/'),
    '/premium?utm_source=facebook&utm_medium=video&utm_campaign=agents-video')
})

test('/lenders goes to /management-firm with the lenders campaign', () => {
  assert.equal(shortLinkTarget('/lenders', '', ''),
    '/management-firm?utm_source=social&utm_medium=video&utm_campaign=lenders-video')
})

test('tags on the short link win; other params are dropped', () => {
  const to = shortLinkTarget('/agents/', '?utm_source=facebook&ref=ABC&fbclid=xyz&foo=bar', 'https://t.co/')
  const q = new URLSearchParams(to!.split('?')[1])
  assert.equal(to!.split('?')[0], '/premium')
  assert.equal(q.get('utm_source'), 'facebook')
  assert.equal(q.get('utm_medium'), 'video')
  assert.equal(q.get('utm_campaign'), 'agents-video')
  assert.equal(q.get('ref'), 'ABC')
  assert.equal(q.get('fbclid'), 'xyz')
  assert.equal(q.get('foo'), null)
})

test('only the two short links count', () => {
  assert.equal(isShortLink('/agents'), true)
  assert.equal(isShortLink('/lenders/'), true)
  assert.equal(isShortLink('/premium'), false)
  assert.equal(isShortLink(null), false)
  assert.equal(shortLinkTarget('/premium', '', ''), null)
})

console.log(`${passed} passed`)
