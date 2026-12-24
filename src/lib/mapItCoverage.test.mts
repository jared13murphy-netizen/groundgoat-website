// Map It on ground with no land-type map (owner 12/20: "a better way to
// handle unmapped states besides an error message"), and Map It opening a
// tract's SAVED land types so it matches the tract panel.
// Run: node src/lib/mapItCoverage.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  coverageOf, coverageNote, shouldStartDrawing, savedFiguresOf, pickTotals, isSavedAnswer,
  acresOnFileOf, acresOnFileNote, parcelFiguresOf,
} from './mapItCoverage.ts'

const sq = { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }
const poly = { cls: 'tillable', geometry: sq }

// ── South Dakota tract, nothing saved, new server ───────────────────
const sdNew = { polygons: [], source: 'none', engine_covered: false, coverage: 'none',
  state: 'SD', state_name: 'South Dakota', state_mapped: false }
assert.equal(coverageOf(sdNew), 'none')
assert.equal(coverageNote(sdNew),
  "Land types aren't mapped in South Dakota yet. Draw them here and we'll total the acres.")
assert.equal(shouldStartDrawing(sdNew), true)
assert.equal(savedFiguresOf(sdNew), null)

// ── the same tract on today's server (no coverage fields) ───────────
// Used to say "Part of this boundary..." in red; none of it is mapped.
const sdOld = { polygons: [], source: 'none', engine_covered: false, state: 'SD' }
assert.equal(coverageOf(sdOld), 'none')
const oldNote = coverageNote(sdOld, 'South Dakota')!
assert.ok(!/part of/i.test(oldNote), 'an unmapped state is never "part"')
assert.equal(oldNote, "Land types aren't filled in for this ground yet. Draw them here and we'll total the acres.")
assert.equal(shouldStartDrawing(sdOld), true)

// ── mapped state, tiles under this outline not published yet ────────
const tilesMissing = { ...sdNew, state: 'IA', state_name: 'Iowa', state_mapped: true }
assert.equal(coverageNote(tilesMissing),
  "Land types aren't filled in for this ground yet. Draw them here and we'll total the acres.")
assert.equal(shouldStartDrawing(tilesMissing), true)
// no state name at all: never "mapped in  yet" or "mapped in null yet"
assert.ok(!/in\s+(null|undefined)?\s*yet/.test(coverageNote({ ...sdNew, state_name: null })!))

// ── outline that straddles the edge of a mapped area ────────────────
const partNew = { polygons: [poly], source: 'engine', engine_covered: false, coverage: 'part',
  state: 'IA', state_name: 'Iowa', state_mapped: true }
const partOld = { polygons: [poly], source: 'engine', engine_covered: false, state: 'IA' }
for (const r of [partNew, partOld]) {
  assert.equal(coverageOf(r), 'part')
  assert.match(coverageNote(r)!, /^Part of this boundary is outside the mapped area/)
  assert.equal(shouldStartDrawing(r), false, 'land types came back: no auto-draw')
}

// ── fully mapped: no note, no auto-draw ─────────────────────────────
for (const r of [{ polygons: [poly], source: 'engine', engine_covered: true, coverage: 'full' },
                 { polygons: [poly], source: 'engine', engine_covered: true }]) {
  assert.equal(coverageOf(r), 'full')
  assert.equal(coverageNote(r), null)
  assert.equal(shouldStartDrawing(r), false)
}
// staff adapter blank answer (engine_covered true, nothing back): quiet
assert.equal(coverageNote({ polygons: [], engine_covered: true }), null)
assert.equal(shouldStartDrawing({ polygons: [], engine_covered: true }), false)
assert.equal(coverageNote(null), null)

// ── saved land types (example: SD tract, 91.96 ac tillable, PI 80.2) ─
const saved = {
  polygons: [poly], source: 'saved', engine_covered: true, coverage: 'full',
  state: 'SD', state_name: 'South Dakota', state_mapped: false,
  saved: { source: 'staff', acres: { tillable: 91.96, pasture: 0, timber: 0, water: 0, other: 0 },
           soil_rating: 80.2, soil_rating_type: 'PI' },
}
assert.equal(isSavedAnswer(saved), true)
assert.equal(coverageNote(saved), null, 'a saved answer is never a "not mapped" note')
assert.equal(shouldStartDrawing(saved), false)
const figs = savedFiguresOf(saved)!
assert.deepEqual(figs.acres, { tillable: 91.96, pasture: 0, timber: 0, water: 0, other: 0 })
assert.deepEqual(figs.soil, { rating: 80.2, rating_type: 'PI' })
// saved even with no shapes: still saved, never an auto-draw
assert.equal(shouldStartDrawing({ ...saved, polygons: [] }), false)
// API decimals may arrive as strings; missing keys are 0
assert.deepEqual(savedFiguresOf({ ...saved, saved: { acres: { tillable: '10.5' }, soil_rating: '71.3', soil_rating_type: null } })!,
  { acres: { tillable: 10.5, pasture: 0, timber: 0, water: 0, other: 0 }, soil: { rating: 71.3, rating_type: null } })
// no tillable ground = no rating (dash rule)
assert.equal(savedFiguresOf({ ...saved, saved: { acres: { pasture: 40 }, soil_rating: 60, soil_rating_type: 'PI' } })!.soil, null)

// totals: saved figures while untouched, measured once edited
const measured = { tillable: 91.87, pasture: 0, timber: 0, water: 0.04, other: 0 }
assert.deepEqual(pickTotals(measured, figs, true), figs.acres)
assert.deepEqual(pickTotals(measured, figs, false), measured)
assert.deepEqual(pickTotals(measured, null, true), measured)

// ── the editor uses all this, and the red error is gone ─────────────
const src = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const hook = src('../components/mapping/useTractEditor.ts')
assert.ok(!/setError\(\s*'Part of this boundary/.test(hook), 'the not-mapped answer must not be a red error')
assert.ok(!/have not been filled in/.test(hook))
assert.match(hook, /coverageNote\(fresh/)
assert.match(hook, /setNotice\(note\)/)
assert.match(hook, /shouldStartDrawing\(fresh\)/)
assert.match(hook, /pickTotals\(t, savedFig, showingSaved\)/)
// the tract id goes to classify on the tract's prewarm and on the Land Types call
assert.equal(hook.split('\n').filter((l) => /classifyBoundary\(/.test(l) && /startTractIdRef\.current[,)]/.test(l)).length, 2)
// the parcel id goes to classify on the parcel prewarm and on the Land Types call
assert.equal(hook.split('\n').filter((l) => /classifyBoundary\(/.test(l) && /parcelIdOf\(/.test(l)).length, 2)
assert.match(hook, /else figs = parcelFiguresOf\(fresh\)/)
// saved shapes are opened as saved: no simplify / tidy on that path
const savedPath = hook.slice(hook.indexOf('if (isSavedAnswer(fresh))'), hook.indexOf('} else {', hook.indexOf('if (isSavedAnswer(fresh))')))
assert.ok(savedPath.length > 0 && !/simplifyShapes|autoTidy|normalizeGeometry/.test(savedPath))
const api = src('./configurableMapping.ts')
assert.match(api, /tract_id: tractId/)

// plain words: no vendors, never "core"
const lib = src('./mapItCoverage.ts')
for (const note of [coverageNote(sdNew), coverageNote(sdOld), coverageNote(tilesMissing), coverageNote(partNew)]) {
  assert.ok(note && !/core|regrid|ssurgo|esri|engine|error/i.test(note), note!)
}
assert.ok(!/\bcore\b/i.test(lib))

// ── acres on file, no shapes, nothing on the map (sandbox 2180af47) ──
// Panel: "16.86 ac tillable". Map It used to total 0.00 ac.
const onFile = { polygons: [], source: 'none', engine_covered: false, coverage: 'none',
  state: 'SD', state_name: 'South Dakota', state_mapped: false,
  saved: { source: 'acres', shapes: false, soil_rating: null, soil_rating_type: null,
           acres: { tillable: 16.86, pasture: 0, timber: 0, water: 0, other: 0 } } }
const of = acresOnFileOf(onFile)!
assert.equal(of.acres.tillable, 16.86)
assert.equal(of.soil, null)                                     // no rating on file: a dash
assert.equal(coverageNote(onFile),
  "This tract has 16.86 tillable acres on file, but no land-type shapes drawn yet. Draw them here and we'll total the acres.")
assert.equal(shouldStartDrawing(onFile), true)
assert.equal(savedFiguresOf(onFile), null)                      // not a saved-shapes answer
const zero = { tillable: 0, pasture: 0, timber: 0, water: 0, other: 0 }
assert.equal(pickTotals(zero, of, true).tillable, 16.86)       // until the first shape
assert.equal(pickTotals({ ...zero, tillable: 4.2 }, of, false).tillable, 4.2)
assert.equal(acresOnFileNote({ acres: { tillable: 16.86, pasture: 0, timber: 1.5, water: 0, other: 0 }, soil: null }),
  "This tract has 16.86 tillable and 1.50 timber acres on file, but no land-type shapes drawn yet. Draw them here and we'll total the acres.")
// the map's shapes win when it has some; no acres on file = nothing
assert.equal(acresOnFileOf({ ...onFile, polygons: [poly] }), null)
assert.equal(acresOnFileOf({ ...onFile, saved: { ...onFile.saved, acres: zero } }), null)
assert.equal(acresOnFileOf({ ...onFile, saved: { ...onFile.saved, shapes: true } }), null)
assert.equal(acresOnFileOf(sdNew), null)
assert.ok(!/core|regrid|ssurgo|esri|engine|error/i.test(coverageNote(onFile)!))
assert.match(hook, /if \(!loaded\.length\) figs = acresOnFileOf\(fresh\)/)

console.log('PASS Map It: saved land types first, calm note for unmapped ground')

// ── a parcel's untouched outline: the bar reads the parcel panel's figures ──
// (AR 97b5ddf2, 12/24: bar 89.91 ac tillable from the tidied shapes, panel 89.49)
const arParcel = { polygons: [poly], source: 'engine', engine_covered: true, coverage: 'full', state: 'AR',
  parcel: { acres: { tillable: 89.49, timber: 3.76, water: 50.28, pasture: 7.82 }, soil_rating: 65.1, soil_rating_type: 'NCCPI' } }
const pf = parcelFiguresOf(arParcel)!
assert.deepEqual(pf.acres, { tillable: 89.49, pasture: 7.82, timber: 3.76, water: 50.28, other: 0 })
assert.deepEqual(pf.soil, { rating: 65.1, rating_type: 'NCCPI' })
assert.deepEqual(pickTotals({ tillable: 89.91, pasture: 0, timber: 3.8, water: 50.1, other: 0 }, pf, true),
  { tillable: 89.49, pasture: 7.82, timber: 3.76, water: 50.28, other: 0 })
// once a shape changes, the bar measures the shapes again
assert.equal(pickTotals({ tillable: 80, pasture: 0, timber: 0, water: 0, other: 0 }, pf, false).tillable, 80)
// no parcel block (outline changed, or an older server): measured as before
assert.equal(parcelFiguresOf({ ...arParcel, parcel: null }), null)
assert.equal(parcelFiguresOf({ polygons: [poly], source: 'engine' }), null)
// no tillable on the parcel: no rating (a dash), never a whole-parcel number
assert.equal(parcelFiguresOf({ ...arParcel, parcel: { acres: { timber: 40 }, soil_rating: 70, soil_rating_type: 'NCCPI' } })!.soil, null)
// a saved answer keeps its own figures
assert.equal(parcelFiguresOf({ ...arParcel, source: 'saved' }), null)
console.log('mapItCoverage parcel figures ok')
