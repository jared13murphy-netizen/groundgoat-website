// County search area (owner 12/22). Run: node src/lib/countySearchArea.test.mts
// Every county outline the map loads must be found by its own name, by the
// way Goat Search and people write it, and as a "Name (ST)" pair.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { countyNameKey, countyFilterTargets, countySearchBounds, padArea, type CountyFeature } from './countySearchArea.ts'

const FIPS: Record<string, string> = {
  '01': 'AL', '02': 'AK', '04': 'AZ', '05': 'AR', '06': 'CA', '08': 'CO', '09': 'CT', '10': 'DE', '11': 'DC',
  '12': 'FL', '13': 'GA', '15': 'HI', '16': 'ID', '17': 'IL', '18': 'IN', '19': 'IA', '20': 'KS', '21': 'KY',
  '22': 'LA', '23': 'ME', '24': 'MD', '25': 'MA', '26': 'MI', '27': 'MN', '28': 'MS', '29': 'MO', '30': 'MT',
  '31': 'NE', '32': 'NV', '33': 'NH', '34': 'NJ', '35': 'NM', '36': 'NY', '37': 'NC', '38': 'ND', '39': 'OH',
  '40': 'OK', '41': 'OR', '42': 'PA', '44': 'RI', '45': 'SC', '46': 'SD', '47': 'TN', '48': 'TX', '49': 'UT',
  '50': 'VT', '51': 'VA', '53': 'WA', '54': 'WV', '55': 'WI', '56': 'WY', '72': 'PR',
}
// the website's own copy must agree with this list
const src = readFileSync(new URL('../data/stateFips.ts', import.meta.url), 'utf8')
for (const [f, a] of Object.entries(FIPS)) if (f !== '72') assert.ok(src.includes(`'${f}': '${a}'`), f)

const geo = JSON.parse(readFileSync(new URL('../../public/data/us-counties.json', import.meta.url), 'utf8'))
const features: CountyFeature[] = geo.features
assert.ok(features.length > 3200)

// ── Keys: every written form of one county is one key.
for (const [a, b] of [
  ['St. Clair', 'st clair'], ['St. Clair', 'Saint Clair'], ['St. Clair', 'St. Clair County'],
  ["O'Brien", 'Obrien'], ["O’Brien", "O'Brien"], ['Doña Ana', 'Dona Ana'], ['Lac qui Parle', 'Lac Qui Parle'],
  ['Ste. Genevieve', 'Sainte Genevieve'], ["Prince George's", 'Prince Georges'], ['Contra Costa', 'contra-costa'],
  ['Jo Daviess', 'JO DAVIESS COUNTY'], ['LaSalle', 'La Salle'], ['De Witt', 'DeWitt'],
]) assert.equal(countyNameKey(a), countyNameKey(b), `${a} vs ${b}`)
assert.notEqual(countyNameKey('Costa'), countyNameKey('Contra Costa'))

// ── Targets.
assert.deepEqual(countyFilterTargets(['Contra Costa'], 'CA'), [{ county: 'Contra Costa', states: ['CA'] }])
assert.deepEqual(countyFilterTargets(['Adams (IL)', 'Lee|ia'], ''), [{ county: 'Adams', states: ['IL'] }, { county: 'Lee', states: ['IA'] }])
assert.deepEqual(countyFilterTargets(['', '  '], 'IL'), [])

// ── Every county in the country is found by its own name and state, and the
//    box is that county's outline (inside the state's span, never empty).
let checked = 0
for (const f of features) {
  const st = FIPS[String(f.properties?.STATE)]
  const name = f.properties?.NAME
  if (!st || !name) continue
  const b = countySearchBounds([name], st, features, FIPS)
  assert.ok(b, `${name}, ${st}`)
  assert.ok(b!.north >= b!.south && b!.east >= b!.west, `${name}, ${st}`)
  assert.ok(b!.north - b!.south < 25 && (b!.east - b!.west) < 60 || st === 'AK', `${name}, ${st} box too big`)
  // the pair form and upper case find the same county
  assert.deepEqual(countySearchBounds([`${name.toUpperCase()} (${st})`], '', features, FIPS), b, `${name} pair`)
  checked++
}
assert.ok(checked > 3200)

// ── The owner's searches.
const cc = countySearchBounds(['Contra Costa'], 'CA', features, FIPS)!
assert.ok(cc.south > 37.6 && cc.north < 38.2 && cc.west > -122.5 && cc.east < -121.5, JSON.stringify(cc))
const slo = countySearchBounds(['San Luis Obispo'], 'CA', features, FIPS)!
assert.ok(slo.south > 34.8 && slo.north < 36.0)
const stc = countySearchBounds(['St. Clair'], 'IL', features, FIPS)!
assert.ok(stc.south > 38.0 && stc.north < 38.8 && stc.west > -90.3)
// two counties: one box around both
const two = countySearchBounds(['Jo Daviess', 'Van Buren (IA)'], 'IL', features, FIPS)!
assert.ok(two.north > 42.4 && two.south < 40.8)
// no state, or no such county: nothing (the caller says so instead of guessing)
assert.equal(countySearchBounds(['Contra Costa'], '', features, FIPS), null)
assert.equal(countySearchBounds(['Costa'], 'CA', features, FIPS), null)
assert.equal(countySearchBounds([], 'CA', features, FIPS), null)
assert.equal(countySearchBounds(['Contra Costa'], 'CA', null, FIPS), null)

const p = padArea({ south: 1, north: 2, west: 3, east: 5 })
assert.ok(p.south < 1 && p.north > 2 && p.west < 3 && p.east > 5)

console.log(`countySearchArea: ok (${checked} counties)`)
