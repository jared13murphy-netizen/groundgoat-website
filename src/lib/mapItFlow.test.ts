/** Run with: node src/lib/mapItFlow.test.ts */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  addStateOffer, cameraFor, chosenParcelId, highlightFeatures, newSessionKey, promptText, savedText, searchErrorText,
  tractSessionId, uniqueTractName, zoomHint, PARCEL_LINES_ZOOM, SEARCH_EXAMPLES, SEARCH_PLACEHOLDER,
  type MapItSearchAnswer,
} from './mapItFlow.ts'

let passed = 0
function test(name: string, fn: () => void) { fn(); passed++; console.log('PASS ', name) }

// ── a second tract is a second saved tract ──────────────────────────────
test('two empty sessions for the same project are different sessions', () => {
  const a = tractSessionId({ kind: 'empty', key: newSessionKey() })
  const b = tractSessionId({ kind: 'empty', key: newSessionKey() })
  assert.notEqual(a, b)
  assert.ok(a && b)
})

test('the same session start is the same session (no reset mid-edit)', () => {
  const k = newSessionKey()
  assert.equal(tractSessionId({ kind: 'empty', key: k }), tractSessionId({ kind: 'empty', key: k }))
  assert.equal(tractSessionId({ kind: 'tract', id: 't1' }), tractSessionId({ kind: 'tract', id: 't1' }))
})

test('a parcel start then "Add another" (empty) is a new session', () => {
  assert.notEqual(tractSessionId({ kind: 'parcel', ll_uuid: 'u1' }), tractSessionId({ kind: 'empty', key: 'k' }))
  assert.notEqual(tractSessionId({ kind: 'boundary', key: 'b1' }), tractSessionId({ kind: 'empty', key: 'k' }))
  assert.equal(tractSessionId(null), null)
})

/**
 * The editor's save model, step for step as useTractEditor runs it: the
 * reset effect clears savedId whenever the session id changes; save() PUTs
 * to savedId when set, else POSTs a new tract. Before the fix the reset was
 * keyed on (ll_uuid, tract id, boundary key) only, so two empty sessions
 * looked identical and the second Save PUT over the first tract.
 */
function simulate(sessionIdOf: (s: any) => string | null) {
  const db: { id: string; name: string }[] = []
  let savedId: string | null = null
  let lastSession: string | null | undefined
  const start = (s: any) => { const id = sessionIdOf(s); if (id !== lastSession) { savedId = null; lastSession = id } }
  const save = (name: string) => {
    if (savedId) { db.find((t) => t.id === savedId)!.name = name; return }
    savedId = `t${db.length + 1}`; db.push({ id: savedId, name })
  }
  start({ kind: 'empty', key: newSessionKey() }); save('Tract 1')
  start({ kind: 'empty', key: newSessionKey() }); save('Tract 2')
  return db
}

test('Add another: the second Save makes a second tract (first not overwritten)', () => {
  const db = simulate(tractSessionId)
  assert.deepEqual(db, [{ id: 't1', name: 'Tract 1' }, { id: 't2', name: 'Tract 2' }])
})

test('regression: the old reset key (no empty key) overwrote the first tract', () => {
  const old = (s: any) => JSON.stringify([s.kind === 'parcel' ? s.ll_uuid : null, s.kind === 'tract' ? s.id : null, s.kind === 'boundary' ? s.key : null])
  assert.deepEqual(simulate(old), [{ id: 't1', name: 'Tract 2' }])
})

test('useTractEditor resets on the session id (guard against a revert)', () => {
  const src = readFileSync(new URL('../components/mapping/useTractEditor.ts', import.meta.url), 'utf8')
  assert.match(src, /const sessionId = tractSessionId\(start/)
  assert.match(src, /\}, \[enabled, sessionId\]\)/)
  assert.match(src, /\{ kind: 'empty'; key\?: string \}/)
})

test('the prompt card and the bar never share a React key (sandbox 12/1: duplicated cards)', () => {
  const src = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
  const keys = Array.from(src.matchAll(/key=\{`(mapit-[a-z]+):\$\{mapItSessionId/g), (m) => m[1])
  assert.deepEqual(keys.sort(), ['mapit-bar', 'mapit-prompt'])
})

// ── default names never collide ─────────────────────────────────────────
test('next tract name in a project: Tract N past the ones there', () => {
  assert.equal(uniqueTractName('', []), 'Tract 1')
  assert.equal(uniqueTractName('', ['Tract 1']), 'Tract 2')
  assert.equal(uniqueTractName('', ['Home Place', 'tract 2']), 'Tract 3')
  assert.equal(uniqueTractName(null, ['Tract 1', 'Tract 2', 'Tract 3']), 'Tract 4')
})

test('a parcel suggestion is kept unless taken', () => {
  assert.equal(uniqueTractName('Parcel 13-19-613-000', ['Tract 1']), 'Parcel 13-19-613-000')
  assert.equal(uniqueTractName('Parcel 13-19-613-000', ['parcel 13-19-613-000']), 'Parcel 13-19-613-000 2')
  assert.equal(uniqueTractName('North 80', ['North 80', 'North 80 2']), 'North 80 3')
})

// ── where the map goes ──────────────────────────────────────────────────
const owner: MapItSearchAnswer = {
  kind: 'owner', title: 'Sullivan · Hancock County, IL', message: '3 parcels highlighted on the map. Click one to choose it, or draw.',
  bounds: [[-91.3, 40.39], [-91.1, 40.42]],
  parcels: [
    { id: 'u1', path: '/us/il/hancock/1', lat: 40.398, lng: -91.109, geometry: { type: 'Polygon', coordinates: [[[-91.11, 40.39], [-91.10, 40.39], [-91.10, 40.40], [-91.11, 40.39]]] } },
    { id: 'u2', path: '/us/il/hancock/2', lat: 40.415, lng: -91.123, geometry: null },
  ],
}

test('owner results fit their parcels', () => {
  assert.deepEqual(cameraFor(owner), { kind: 'fit', bounds: owner.bounds, maxZoom: 16 })
})

test('a point lands where parcel lines show', () => {
  const c = cameraFor({ kind: 'point', message: 'x', center: [-91.13, 40.41], zoom: 16 })
  assert.deepEqual(c, { kind: 'center', center: [-91.13, 40.41], zoom: 16 })
  assert.ok((c as any).zoom >= PARCEL_LINES_ZOOM)
})

test('a one-point box gets a frame; messages never move the map', () => {
  const c = cameraFor({ kind: 'parcels', message: 'x', bounds: [[-91, 40], [-91, 40]] }) as any
  assert.ok(c.bounds[0][0] < -91 && c.bounds[1][0] > -91)
  assert.equal(cameraFor({ kind: 'message', message: 'Check the spelling.' }), null)
  assert.equal(cameraFor({ kind: 'outside', message: 'x', add_state: 'MO' }), null)
})

test('zoom hint only below the parcel-line zoom', () => {
  assert.equal(zoomHint(12, owner), null)
  assert.match(zoomHint(9, owner)!, /Click a highlighted parcel/)
  assert.match(zoomHint(9, { kind: 'place', message: 'x' })!, /Zoom in until parcel lines show/)
})

// ── highlight + choose ──────────────────────────────────────────────────
test('highlight: an outline where there is one, a dot on every parcel', () => {
  const fc = highlightFeatures(owner.parcels)
  assert.equal(fc.features.length, 3)
  assert.deepEqual(fc.features.map((f) => [f.geometry.type, f.properties!.id]),
    [['Polygon', 'u1'], ['Point', 'u1'], ['Point', 'u2']])
  assert.equal(fc.features[0].properties!.path, '/us/il/hancock/1')
  assert.deepEqual(highlightFeatures(null).features, [])
})

test('choose: the clicked id, a tile path, or nothing', () => {
  assert.equal(chosenParcelId({ id: 'u1', path: '/us/il/x' }), 'u1')
  assert.equal(chosenParcelId({ path: '/us/il/hancock/9' }), '/us/il/hancock/9')
  assert.equal(chosenParcelId({ ll_uuid: 'abc', path: 'p' }), 'abc')
  assert.equal(chosenParcelId({ id: '' }), null)
  assert.equal(chosenParcelId(undefined), null)
})

// ── the words ───────────────────────────────────────────────────────────
test('prompt card words (mockup)', () => {
  assert.deepEqual(promptText('Home Farm', null), { title: 'Add a tract to Home Farm', line: 'Go to the spot, then draw it or choose a parcel.' })
  assert.deepEqual(promptText('Home Farm', owner), { title: 'Sullivan · Hancock County, IL', line: owner.message })
  assert.deepEqual(promptText('Home Farm', { kind: 'message', message: 'Check the spelling.' }),
    { title: 'Add a tract to Home Farm', line: 'Check the spelling.' })
  assert.equal(SEARCH_PLACEHOLDER, 'Owner, parcel ID, county, township, section, or lat/lng')
  assert.match(SEARCH_EXAMPLES, /^Examples: John Smith, Hancock IL · .* — or just move the map$/)
})

test('after-save popup words (mockup)', () => {
  assert.deepEqual(savedText('North 80', 'Home Farm'), { title: 'North 80 saved to Home Farm', line: 'Add another tract to this project?' })
  assert.equal(savedText('', null).title, 'Your tract saved to your project')
})

test('search errors are sentences, never codes or browser errors', () => {
  const plain = "That search didn't go through. Please try it again, or move the map to the spot."
  assert.equal(searchErrorText(new Error('Request failed (500)')), plain)
  assert.equal(searchErrorText(new Error('need_state')), plain)
  assert.equal(searchErrorText(new TypeError('Failed to fetch')), plain)
  assert.equal(searchErrorText(new Error('signal is aborted without reason')), plain)
  assert.equal(searchErrorText(null), plain)
  assert.equal(searchErrorText(new Error('Projects and saved farms are included with Premium and firm plans. Upgrade to save projects.')),
    'Projects and saved farms are included with Premium and firm plans. Upgrade to save projects.')
})

test('owner 12/1: no × on the workflow popups; text-only Cancel at the bottom', () => {
  const src = readFileSync(new URL('../components/mapping/MapItPrompt.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /<X\b|×<|lucide-react'.*\bX\b/)
  assert.match(src, /<PopupCancel tone="dark" onClick=\{p\.onKeepEditing\}/)
  assert.match(src, /<PopupCancel tone="dark" onClick=\{p\.onCancel\}/)
  const pc = readFileSync(new URL('../components/PopupCancel.tsx', import.meta.url), 'utf8')
  assert.match(pc, /light: '#52525B', dark: '#A1A1AA'/)
  assert.match(pc, /background: 'none', border: 'none'/)
})

test('Add a State hand-off only for a plan limited to its states (CONTRACT §1)', () => {
  const outside: MapItSearchAnswer = { kind: 'outside', message: 'That is outside your plan.', add_state: 'IA' }
  assert.equal(addStateOffer(outside, true), 'IA', 'switch OFF: offered as today')
  assert.equal(addStateOffer(outside, false), null, 'every-state plan: never offered')
  assert.equal(addStateOffer({ ...outside, add_state: null }, true), null)
  assert.equal(addStateOffer({ kind: 'place', message: 'x', add_state: 'IA' }, true), null)
  assert.equal(addStateOffer(null, true), null)
  const prompt = readFileSync(new URL('../components/mapping/MapItPrompt.tsx', import.meta.url), 'utf8')
  assert.ok(prompt.includes('addStateOffer(a, !!p.stateLimited)'))
  const map = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
  assert.ok(map.includes('stateLimited={allowedStates != null}'))
})

console.log(`\n${passed} passed`)
