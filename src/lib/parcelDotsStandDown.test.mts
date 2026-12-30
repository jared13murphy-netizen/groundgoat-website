// The parcel tile dots stand down for every filter they can't express, so
// zooming in never brings back sales outside the search (12/30: $/acre and
// "within N miles" were missing).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parcelDataDotFiltersActive as standDown } from './parcelDotsFilterGate.ts'

for (const f of [
  { soilRatingMin: '120' }, { soilRatingMax: '130' }, { pctTillableMin: '70' }, { pctTillableMax: '90' },
  { tillableAcresMin: '40' }, { tillableAcresMax: '80' }, { landTypes: ['farm'] },
  { pricePerAcreMin: '10000' }, { pricePerAcreMax: '15000' },
  { nearLat: '41.86', nearLng: '-87.61', radiusMiles: '10' },
]) assert.equal(standDown(f), true, JSON.stringify(f))

// What the tile dots do carry, and an incomplete radius (never sent), keep them.
for (const f of [
  {}, { landTypes: [] }, { pricePerAcreMin: '', pricePerAcreMax: '', nearLat: '', nearLng: '', radiusMiles: '' },
  { nearLat: '41.86', nearLng: '-87.61', radiusMiles: '' }, { statuses: ['sold'] },
]) assert.equal(standDown(f), false, JSON.stringify(f))

// The map uses this one rule, with no copy of its own.
const map = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
assert.ok(!map.includes('function parcelDataDotFiltersActive'))
assert.equal(map.match(/parcelDataDotFiltersActive\(/g)?.length, 4)
console.log('parcelDotsStandDown: ok')
