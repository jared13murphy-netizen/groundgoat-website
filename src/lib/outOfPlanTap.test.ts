/**
 * outOfPlanTap — a click on land in a state outside the plan offers that
 * state (owner 12/11). No test harness: run with
 *   node src/lib/outOfPlanTap.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { notInPlanState, stateNameAtPoint, shouldAskAboutClick, addStateHref, STATE_NOT_IN_PLAN } from './outOfPlanTap.ts'

let passed = 0
function test(name: string, fn: () => void) { fn(); passed++; console.log(`ok - ${name}`) }

test('reads the server answer', () => {
  assert.equal(notInPlanState({ detail: { code: STATE_NOT_IN_PLAN, state: 'MN', message: 'No parcel at that location' } }), 'MN')
  assert.equal(notInPlanState({ detail: { code: STATE_NOT_IN_PLAN, state: 'mn' } }), 'MN')
  assert.equal(notInPlanState({ detail: 'No parcel at that location' }), null)
  assert.equal(notInPlanState({ detail: { code: STATE_NOT_IN_PLAN } }), null)
  assert.equal(notInPlanState({ detail: { code: STATE_NOT_IN_PLAN, state: 'Minnesota' } }), null)
  assert.equal(notInPlanState({ detail: { code: 'premium_required', state: 'MN' } }), null)
  assert.equal(notInPlanState(null), null)
})

test('state outlines', () => {
  const geo = JSON.parse(readFileSync(new URL('../../public/data/us-states.json', import.meta.url), 'utf8'))
  assert.equal(stateNameAtPoint(geo, -96.79, 46.88), 'North Dakota')   // Fargo
  assert.equal(stateNameAtPoint(geo, -96.70, 46.87), 'Minnesota')      // Moorhead
  assert.equal(stateNameAtPoint(geo, -40, 30), null)
  assert.equal(stateNameAtPoint(null, -96.7, 46.8), null)
})

test('when to ask the server', () => {
  const nd = { allowedStates: ['ND'], zoom: 13, minZoom: 11, maxStates: 5 }
  assert.equal(shouldAskAboutClick({ ...nd, pointState: 'MN' }), true)
  assert.equal(shouldAskAboutClick({ ...nd, pointState: 'ND' }), false)
  assert.equal(shouldAskAboutClick({ ...nd, pointState: null }), false)
  assert.equal(shouldAskAboutClick({ ...nd, zoom: 9, pointState: 'MN' }), false)
  assert.equal(shouldAskAboutClick({ ...nd, allowedStates: null, pointState: 'MN' }), false)
  assert.equal(shouldAskAboutClick({ ...nd, allowedStates: [], pointState: 'MN' }), false)
  assert.equal(shouldAskAboutClick({ ...nd, allowedStates: ['ND', 'SD', 'IA', 'NE', 'KS'], pointState: 'MN' }), false) // at the cap
})

test('opens the existing Add a State modal on that state', () => {
  assert.equal(addStateHref('North Dakota'), '/account/subscription?add=North%20Dakota')
})

console.log(`\n${passed} passed`)
