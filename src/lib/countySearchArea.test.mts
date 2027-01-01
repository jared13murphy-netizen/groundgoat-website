// County search area (owner 12/22). Run: node src/lib/countySearchArea.test.mts
// Every county outline the map loads must be found by its own name, by the
// way Goat Search and people write it, and as a "Name (ST)" pair.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { STATE_SEARCH_BOUNDS } from '../data/stateSearchBounds.ts'
import { countyNameKey, countyFilterTargets, countySearchBounds, noMatchMessage, padArea, unionArea, answerArea, mayShowNoMatch, type CountyFeature, type AnswerPlace } from './countySearchArea.ts'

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
assert.ok(/areaDots = fetchDurableDotsForBounds\(box, \{ bypassZoomGate: true \}\)/.test(em), 'sales for the answer\'s ground')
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
  assert.equal(none, 'Nothing matched that search.')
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

{
  // Owner 12/23: "hunting land sales in Kentucky" (no auctions in Kentucky)
  // said "Nothing matched that search." while Kentucky has 1,234 sales. A state
  // search with no auction tracts goes to the state and loads its sales.
  const KY: Record<string, [[number, number], [number, number]]> = { KY: [[-89.57, 36.5], [-81.96, 39.15]], TN: [[-90.31, 34.98], [-81.65, 36.68]] }
  const where = (filters: AnswerPlace) => answerArea(filters, features, FIPS, KY)
  assert.deepEqual(where({ stateFilter: 'ky' }), { west: -89.57, south: 36.5, east: -81.96, north: 39.15 })
  const two = where({ stateFilter: 'KY,TN' })!
  assert.equal(two.south, 34.98); assert.equal(two.north, 39.15)
  assert.equal(where({ stateFilter: '' }), null)
  assert.equal(where({ stateFilter: 'ZZ' }), null)
  // Every state has a box to go to, the same numbers as the app's.
  const data = readFileSync(new URL('../data/stateSearchBounds.ts', import.meta.url), 'utf8')
  const boxes = [...data.matchAll(/^  ([A-Z]{2}): \[\[(-?[\d.]+), (-?[\d.]+)\], \[(-?[\d.]+), (-?[\d.]+)\]\],$/gm)]
  assert.equal(boxes.length, 51, 'all 50 states + DC')
  for (const m of boxes) assert.ok(+m[2] < +m[4] && +m[3] < +m[5], m[1])
  // The one rule: never while loading, never when results are on the map.
  assert.equal(mayShowNoMatch({ stillLoading: true, resultsShown: false }), false)
  assert.equal(mayShowNoMatch({ stillLoading: false, resultsShown: true }), false)
  assert.equal(mayShowNoMatch({ stillLoading: false, resultsShown: false }), true)
  // The map: one place that says it, after the wait, through the rule.
  const src = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
  const zero = src.slice(src.indexOf('const sayNoMatch = '), src.indexOf('.catch(e => {', src.indexOf('const sayNoMatch = ')))
  assert.ok(zero.includes('await salesSettled()'))
  assert.equal((zero.match(/sayNoMatch\(/g) || []).length, 1, 'one call site, after the wait')
  assert.ok(zero.indexOf('await salesSettled()') < zero.indexOf('mayShowNoMatch('))
  console.log('countySearchArea: state search area + empty-message rule')
}

{
// Every filter answer the server can send (main.py chat_filter: stateFilter,
// countyFilters, townshipFilters, nearLat/nearLng/radiusMiles). [name, filters,
// a point that must be inside, or null = the answer names no place]
const NASH = { nearLat: '36.1627', nearLng: '-86.7816', radiusMiles: '50' }
const SHAPES: Array<[string, AnswerPlace & Record<string, unknown>, [number, number] | null]> = [
  ['near a place, no state (Nashville 12/30)', { ...NASH, salePriceMin: '5000000' }, [36.16, -86.78]],
  ['near home with a radius', { nearLat: '40.41', nearLng: '-91.13', radiusMiles: '25' }, [40.41, -91.13]],
  ['company in a town: empty counties + near', { countyFilters: [], ...NASH }, [36.16, -86.78]],
  ['near + state', { stateFilter: 'TN', ...NASH }, [36.16, -86.78]],
  ['county + state', { stateFilter: 'IL', countyFilters: ['Hancock'] }, [40.4, -91.2]],
  ['several counties', { stateFilter: 'IL', countyFilters: ['Hancock', 'Adams'] }, [39.9, -91.2]],
  ['county pairs across states', { stateFilter: '', countyFilters: ['Hancock (IL)', 'Lee (IA)'] }, [40.6, -91.4]],
  ['county with no state', { countyFilters: ['Contra Costa'] }, [37.9, -122.0]],
  ['township in a county', { stateFilter: 'IL', countyFilters: ['Hancock'], townshipFilters: ['Carthage'] }, [40.4, -91.13]],
  ['one state', { stateFilter: 'KY' }, [37.5, -85.3]],
  ['several states', { stateFilter: 'KY,TN' }, [36.0, -86.0]],
  ['county not on the outlines, with its state', { stateFilter: 'KY', countyFilters: ['Nowhere'] }, [37.5, -85.3]],
  ['near with no radius falls back to the state', { stateFilter: 'TN', nearLat: '36.16', nearLng: '-86.78' }, [35.8, -86.4]],
  ['price only, nationwide', { salePriceMin: '5000000' }, null],
  ['company only', { companyName: 'Sullivan Auctioneers', stateFilter: '' }, null],
  ['township with no county or state', { townshipFilters: ['Carthage'] }, null],
]
for (const [name, filters, point] of SHAPES) {
  const a = answerArea(filters, features, FIPS, STATE_SEARCH_BOUNDS)
  if (!point) { assert.equal(a, null, name); continue }
  assert.ok(a && a.south <= point[0] && a.north >= point[0] && a.west <= point[1] && a.east >= point[1], `${name}: ${JSON.stringify(a)}`)
  assert.ok(a.north - a.south < 12 && a.east - a.west < 14, `${name} is the place, not the country`)
}
// The near box holds the whole circle.
const a = answerArea(NASH, null, FIPS, STATE_SEARCH_BOUNDS)!
const dLat = 50 / 69.09
const dLng = dLat / Math.cos((36.1627 * Math.PI) / 180)
assert.ok(a.north >= 36.1627 + dLat && a.south <= 36.1627 - dLat && a.east >= -86.7816 + dLng && a.west <= -86.7816 - dLng)
assert.ok(a.north - a.south < 1.6 && a.east - a.west < 2)
// Owner, parcel, section, address and place-name answers carry their own box.
const src = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
assert.ok(src.includes('const fit = data.bbox || outlineBounds(outline)'))
// The map goes to the answer before anything is asked for.
const go = src.indexOf('goToAnswer(outlines)')
assert.ok(go > 0 && go < src.indexOf('return fetchWithAuth(url, { signal: ac.signal })', go), 'move first, then load')
console.log(`countySearchArea: ${SHAPES.length} answer shapes`)
}
