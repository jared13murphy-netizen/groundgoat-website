import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ADD_ALL_LIMIT, REPORT_MAX, reportRoom, pickDotsToAdd, addAllLabel } from './addAllLimit.ts'

assert.equal(ADD_ALL_LIMIT, 50)
assert.equal(REPORT_MAX, 50)
assert.equal(reportRoom(48), 2); assert.equal(reportRoom(70), 0)
assert.equal(pickDotsToAdd(Array.from({ length: 300 }, (_, i) => ({ lat: i, lng: 0 })), [0, 0], reportRoom(48)).length, 2)
assert.equal(addAllLabel(300, null, 0), 'Report is full (50)')
const many = Array.from({ length: 2810 }, (_, i) => ({ lat: 47 + i * 0.001, lng: -94.5 }))
const picked = pickDotsToAdd(many, [-94.5, 47.68])
assert.equal(picked.length, 50)
assert.ok(Math.abs(picked[0].lat - 47.68) < 0.0011)
assert.ok(picked.every((d) => Math.abs(d.lat - 47.68) <= 0.026))
// no anchor -> the middle of the result, still capped
const mid = pickDotsToAdd(many, null)
assert.equal(mid.length, 50)
assert.ok(mid.every((d) => Math.abs(d.lat - (47 + 2.809 / 2)) <= 0.026))
// small results untouched
const few = [{ lat: 1, lng: 1 }, { lat: 2, lng: 2 }]
assert.deepEqual(pickDotsToAdd(few, [0, 0]), few)
assert.equal(addAllLabel(12, null), 'Add All to Report')
assert.equal(addAllLabel(2810, null), 'Add 50 Closest to Report')
assert.equal(addAllLabel(2810, { done: 3, total: 50 }), 'Adding 3/50…')
const src = readFileSync(new URL('../app/access/page.tsx', import.meta.url), 'utf8')
assert.ok(src.includes('pickDotsToAdd('), 'Add All must use pickDotsToAdd')
assert.ok(src.includes('REPORT_MAX'), 'clicking in sales must respect the report maximum too')
console.log('PASS add-all limit')
