// Christmas home video window (owner 12/17). Run: node src/lib/holidayVideo.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { HOLIDAY_START, HOLIDAY_END, holidayOn } from './holidayVideo.ts'

// Both switch times are 8:00 am Central — the same instant for every visitor.
const central = (ms: number) => new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
}).format(new Date(ms))
assert.equal(central(HOLIDAY_START), 'Dec 18, 2026, 8:00 AM CST')
assert.equal(central(HOLIDAY_END), 'Dec 26, 2026, 8:00 AM CST')
// e.g. a visitor in Tokyo or Los Angeles flips at that same instant
assert.equal(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tokyo', hour: 'numeric', day: 'numeric' }).format(new Date(HOLIDAY_START)), '18, 11 PM')
assert.equal(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric' }).format(new Date(HOLIDAY_START)), '6 AM')

assert.equal(holidayOn(HOLIDAY_START - 1), false)
assert.equal(holidayOn(HOLIDAY_START), true)
assert.equal(holidayOn(HOLIDAY_END - 1), true)
assert.equal(holidayOn(HOLIDAY_END), false)
assert.equal(holidayOn(Date.UTC(2026, 11, 17, 12), 'preview'), true)
assert.equal(holidayOn(HOLIDAY_START + 1, 'off'), false)
assert.equal(holidayOn(HOLIDAY_START + 1, ['off']), false)
assert.equal(holidayOn(HOLIDAY_START + 1, 'other'), true)

// never autoplays with sound: no autoplay attribute, muted in code before play()
const src = readFileSync(new URL('../components/PromoVideo.tsx', import.meta.url), 'utf8')
const band = src.slice(src.indexOf('function HolidayVideoSection'), src.indexOf('export function WhatIsGroundGoatButton'))
assert.ok(!/autoPlay/.test(band))
assert.ok(band.indexOf('v.muted = true') < band.indexOf('v.play()'))
assert.ok(band.includes('poster={HOLIDAY_POSTER}') && band.includes('muted') && band.includes('controls'))
// decided on the server: no placeholder band
const home = src.slice(src.indexOf('export function HomeVideoSection'), src.indexOf('function HolidayVideoSection'))
assert.ok(!home.includes('aria-hidden') && home.includes('useState<boolean>(initialHoliday)'))
const page = readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8')
assert.ok(page.includes("export const dynamic = 'force-dynamic'") && page.includes('holidayOn(now, searchParams?.holiday)'))
console.log('holidayVideo ok')
