import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { MAX_ROW_REQUESTS, requestSlot, withRowSlot, _slotState } from './requestSlots.ts'

const tick = () => new Promise((r) => setTimeout(r, 0))

assert.equal(MAX_ROW_REQUESTS, 4)

// 76 rows at once: never more than 4 in flight, every one runs, results unchanged
let inFlight = 0
let peak = 0
const order: number[] = []
const results = await Promise.all(Array.from({ length: 76 }, (_, i) => withRowSlot(async () => {
  inFlight++; peak = Math.max(peak, inFlight)
  await tick()
  inFlight--; order.push(i)
  return i * 2
})))
assert.equal(peak, 4)
assert.deepEqual(results, Array.from({ length: 76 }, (_, i) => i * 2))
assert.equal(order.length, 76)
assert.deepEqual(_slotState(), { active: 0, waiting: 0 })

// a failing request still frees its slot
await assert.rejects(withRowSlot(async () => { throw new Error('boom') }))
assert.deepEqual(_slotState(), { active: 0, waiting: 0 })

// cancel before grant (row removed while queued) and after grant (unmount)
const held = await Promise.all([0, 1, 2, 3].map(() => requestSlot().ready))
const queued = requestSlot()
assert.deepEqual(_slotState(), { active: 4, waiting: 1 })
queued.cancel()
assert.deepEqual(_slotState(), { active: 4, waiting: 0 })
const granted = requestSlot()
held[0](); held[0]() // double release is ignored
await granted.ready
assert.deepEqual(_slotState(), { active: 4, waiting: 0 })
granted.cancel(); granted.cancel()
held.slice(1).forEach((r) => r())
assert.deepEqual(_slotState(), { active: 0, waiting: 0 })

// both per-row callers go through the limiter
const hook = readFileSync(new URL('./useFreshParcelFigures.ts', import.meta.url), 'utf8')
assert.ok(hook.includes('withRowSlot(() => fetchWithAuth('), 'fresh figures must use the row limiter')
const thumb = readFileSync(new URL('../components/CardThumb.tsx', import.meta.url), 'utf8')
assert.ok(thumb.includes('requestSlot()') && thumb.includes('slot.cancel()'), 'card thumbs must use the row limiter')
console.log('PASS request slots')
