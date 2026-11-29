import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ADD_ALL_LIMIT, pickDotsToAdd, addAllLabel } from './addAllLimit.ts'

assert.equal(ADD_ALL_LIMIT, 100)
const many = Array.from({ length: 2810 }, (_, i) => ({ lat: 47 + i * 0.001, lng: -94.5 }))
const picked = pickDotsToAdd(many, [-94.5, 47.68])
assert.equal(picked.length, 100)
assert.ok(Math.abs(picked[0].lat - 47.68) < 0.0011)
assert.ok(picked.every((d) => Math.abs(d.lat - 47.68) <= 0.051))
// no anchor -> the middle of the result, still capped
const mid = pickDotsToAdd(many, null)
assert.equal(mid.length, 100)
assert.ok(mid.every((d) => Math.abs(d.lat - (47 + 2.809 / 2)) <= 0.051))
// small results untouched
const few = [{ lat: 1, lng: 1 }, { lat: 2, lng: 2 }]
assert.deepEqual(pickDotsToAdd(few, [0, 0]), few)
assert.equal(addAllLabel(12, null), 'Add All to Report')
assert.equal(addAllLabel(2810, null), 'Add 100 Closest to Report')
assert.equal(addAllLabel(2810, { done: 3, total: 100 }), 'Adding 3/100…')
const src = readFileSync(new URL('../app/access/page.tsx', import.meta.url), 'utf8')
assert.ok(src.includes('pickDotsToAdd('), 'Add All must use pickDotsToAdd')
console.log('PASS add-all limit')
