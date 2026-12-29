// The Explore map needs MapLibre's own fix for labels without room (5.22.0,
// #7364: they are no longer painted). Older versions paint all 84,000 parcel
// labels of a Chicago view to show 175. Run: node src/lib/maplibreVersion.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const json = (p: string) => JSON.parse(readFileSync(new URL('../../' + p, import.meta.url), 'utf8'))
const pinned = json('package.json').dependencies['maplibre-gl']
assert.match(pinned, /^\d+\.\d+\.\d+$/, 'pin maplibre-gl to one exact version')
const [major, minor] = pinned.split('.').map(Number)
assert.ok(major > 5 || (major === 5 && minor >= 22), pinned)
assert.equal(json('package-lock.json').packages['node_modules/maplibre-gl'].version, pinned)
console.log('maplibreVersion: passed')
