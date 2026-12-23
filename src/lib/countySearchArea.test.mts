// County search area (owner 12/22). Run: node src/lib/countySearchArea.test.mts
// Every county outline the map loads must be found by its own name, by the
// way Goat Search and people write it, and as a "Name (ST)" pair.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { countyNameKey, countyFilterTargets, countySearchBounds, noMatchMessage, padArea, unionArea, type CountyFeature } from './countySearchArea.ts'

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

// ── Independent cities (VA, MO St. Louis, MD Baltimore): "X City" is the city,
//    the plain name is the county, a city with no county twin is found plain.
const area = (b: any) => (b.north - b.south) * (b.east - b.west)
const ricC = countySearchBounds(['Richmond City'], 'VA', features, FIPS)!
const ricK = countySearchBounds(['Richmond'], 'VA', features, FIPS)!
assert.ok(ricC && ricK && ricC.south > 37.4 && ricC.north < 37.65 && ricC.west > -77.65, JSON.stringify(ricC))
assert.ok(ricK.north > 37.8 && ricK.east > -76.9, JSON.stringify(ricK))   // Northern Neck, not the city
const stlC = countySearchBounds(['St. Louis City'], 'MO', features, FIPS)!
const stlK = countySearchBounds(['St. Louis'], 'MO', features, FIPS)!
assert.ok(area(stlC) < area(stlK) / 4, 'St. Louis city vs county')
assert.ok(countySearchBounds(['Baltimore City'], 'MD', features, FIPS))
assert.ok(countySearchBounds(['St Louis city'], 'MO', features, FIPS))
assert.ok(countySearchBounds(['Alexandria'], 'VA', features, FIPS), 'city with no county twin')
assert.ok(countySearchBounds(['Alexandria City'], 'VA', features, FIPS))
const chc = countySearchBounds(['Charles City'], 'VA', features, FIPS)!
assert.ok(chc && chc.north < 37.5 && chc.east > -77.3, 'Charles City County')
assert.ok(countySearchBounds(['Carson City'], 'NV', features, FIPS))
assert.equal(countySearchBounds(['Peoria City'], 'IL', features, FIPS), null)

const p = padArea({ south: 1, north: 2, west: 3, east: 5 })
assert.ok(p.south < 1 && p.north > 2 && p.west < 3 && p.east > 5)

assert.deepEqual(unionArea({ south: 1, north: 2, west: 3, east: 4 }, { south: 0, north: 1.5, west: 3.5, east: 6 }), { south: 0, north: 2, west: 3, east: 6 })
// ExploreMap wiring: a county search with tracts frames the whole county
// (outline + tracts) and loads the county's sales for that box.
const em = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
assert.ok(em.includes('? unionArea(padArea(county), t0)'), 'county + tracts box')
assert.ok(/fetchDurableDotsForBounds\(box, \{ bypassZoomGate: true \}\)\n\s*\}\)\(\)/.test(em), 'county sales for the framed box')
console.log(`countySearchArea: ok (${checked} counties)`)

// Every row of the counties table (production, read 12/22: 3,147 rows, plus
// Virginia's four "<name> City" places that share a county's name) frames the
// whole place, by the one rule above: counties, parishes, independent cities,
// boroughs and census areas, planning regions (owner 12/22).
{
  const rows: Array<[string, string]> = JSON.parse(readFileSync(new URL('./__fixtures__/counties_table.json', import.meta.url), 'utf8'))
  assert.equal(rows.length, 3147)
  rows.push(['VA', 'Richmond City'], ['VA', 'Roanoke City'], ['VA', 'Fairfax City'], ['VA', 'Franklin City'])
  const missing: string[] = []
  for (const [st, name] of rows) {
    const b = countySearchBounds([name], st, features, FIPS)
    if (!b || !(b.north > b.south) || !(b.east > b.west) || b.north - b.south > 12) missing.push(`${name}, ${st}`)
  }
  assert.deepEqual(missing, [], 'every counties-table place has its own outline')
  // A city and the county of its name are two different boxes.
  for (const [st, n] of [['VA', 'Richmond'], ['VA', 'Roanoke'], ['VA', 'Fairfax'], ['VA', 'Franklin'], ['MD', 'Baltimore'], ['MO', 'St. Louis']]) {
    const city = countySearchBounds([`${n} City`], st, features, FIPS)!
    const county = countySearchBounds([n], st, features, FIPS)!
    assert.notDeepEqual(city, county, `${n} city vs county`)
  }
  console.log(`countySearchArea: every counties-table row framed (${rows.length})`)
}

// Owner 12/23: parcel sales on screen are a complete answer — no message, and
// no message anywhere says auctions are missing. Nothing matched keeps its line.
{
  assert.equal(noMatchMessage(false, true), null)
  assert.equal(noMatchMessage(true, true), null)
  const none = noMatchMessage(false, false)
  assert.equal(none, 'Nothing was found for that search.')
  assert.ok(noMatchMessage(true, false))
  const MISSING = /no auction tracts matched|recorded parcel sales|\b(0|no|zero) auctions?\b/i
  for (const sales of [true, false]) for (const seller of [true, false]) {
    const m = noMatchMessage(seller, sales)
    if (sales) assert.equal(m, null)
    else assert.ok(!MISSING.test(m || ''), String(m))
  }
  const src = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
  assert.ok(!/No auction tracts matched\.? ?Showing/.test(src), 'old yellow banner text is gone')
  console.log('countySearchArea: sales shown means no auction-missing message')
}
