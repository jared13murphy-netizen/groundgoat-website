/**
 * Find Comps subject card (SubjectStrip) for a PARCEL subject: it prints the
 * server's figures.display strings — the same ones the parcel panel prints —
 * and never a number built on the client. Run with
 *   node src/lib/subjectStripTiles.test.ts
 */
import assert from 'node:assert/strict'
// @ts-ignore TS5097: node runs this file directly
import { findServerFigures, fromServerFigures } from './parcelFigures.ts'
// @ts-ignore TS5097: node runs this file directly
import { subjectStripTiles } from './subjectStripTiles.ts'

let passed = 0
function test(name: string, fn: () => void) { fn(); passed++; console.log(`ok - ${name}`) }

const DISPLAY = {
  acres: '40.12', tillable_acres: '36.50', pct_tillable: '91%', rating: '131.2', rating_label: 'PI',
}
const FIGURES = {
  acres: 40.12, tillable_acres: 36.5, pct_tillable: 0.9097, rating: 131.24, rating_label: 'PI',
  remeasuring: false, display: DISPLAY,
}
// GET /api/comparables/parcel/{ll_uuid}: the subject's contract object rides in
// search_criteria.subject_figures (backend _comparables_for_subject).
const ANSWER = {
  comparables: [],
  search_criteria: {
    subject_kind: 'parcel', subject_acres: 40.12, subject_tillable_acres: 36.5,
    subject_pct_tillable: 90.97, subject_soil_rating: 131.24, subject_soil_rating_type: 'PI',
    subject_figures: FIGURES,
  },
}

test('the comparables answer hands its subject_figures to the card', () => {
  const sc = ANSWER.search_criteria
  const sf = findServerFigures(sc, (ANSWER as any).subject, ANSWER)
  assert.ok(sf, 'subject_figures must be found')
  const fig = fromServerFigures(sf!)
  assert.deepEqual(fig.display, DISPLAY)
})

test('parcel subject card prints the server strings verbatim', () => {
  const fig = fromServerFigures(findServerFigures(ANSWER.search_criteria)!)
  const tiles = subjectStripTiles({
    totalAcres: 40.12, tillableAcres: 36.5, pctTillable: 90.97, soilRating: 131.24, soilRatingType: 'PI',
    display: fig.display, serverOnly: true,
  })
  assert.deepEqual(tiles.map(t => t[1]), ['40.12', '36.50', '91%', '131.2'])
  assert.equal(tiles[3][0], 'PI')
})

test('parcel subject with no server strings is a dash, never a client number', () => {
  const tiles = subjectStripTiles({ totalAcres: 40.12, tillableAcres: 36.5, pctTillable: 90.97, soilRating: 131.24, serverOnly: true })
  assert.deepEqual(tiles.map(t => t[1]), ['—', '—', '—', '—'])
})

test('tract subject keeps the numeric path', () => {
  const tiles = subjectStripTiles({ totalAcres: 40.12, tillableAcres: 36.5, pctTillable: 90.97, soilRating: 131.24, soilRatingType: 'PI' })
  assert.equal(tiles[0][1], '40.12')
  assert.notEqual(tiles[1][1], '—')
})

console.log(`\n${passed} passed`)
