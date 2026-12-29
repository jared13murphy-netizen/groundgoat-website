// The MapLibre version and the two guards in maplibre.ts.
// Run: node src/lib/maplibreVersion.test.mts
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

// 5.22.0 (#7364) stops painting labels that have no room. Older versions paint
// all 84,000 parcel labels of a Chicago view to show 175.
const json = (p: string) => JSON.parse(readFileSync(new URL('../../' + p, import.meta.url), 'utf8'))
const pinned = json('package.json').dependencies['maplibre-gl']
assert.match(pinned, /^\d+\.\d+\.\d+$/, 'pin maplibre-gl to one exact version')
const [major, minor] = pinned.split('.').map(Number)
assert.ok(major > 5 || (major === 5 && minor >= 22), pinned)
assert.equal(json('package-lock.json').packages['node_modules/maplibre-gl'].version, pinned)

// Every map gets MapLibre from maplibre.ts, or it would miss the guards.
const files = execSync('git ls-files src', { encoding: 'utf8' }).split('\n').filter(f => /\.tsx?$/.test(f) && !/\.test\./.test(f))
for (const f of files) {
  if (f === 'src/lib/maplibre.ts') continue
  assert.doesNotMatch(readFileSync(f, 'utf8'), /^import (?!type ).*from 'maplibre-gl'|(import|require)\('maplibre-gl'\)/m, `${f}: import it from '@/lib/maplibre'`)
}

// In an old Safari: one tile worker, and a worker that gets Object.hasOwn.
const g = globalThis as any
Object.defineProperty(g, 'navigator', { configurable: true, value: { hardwareConcurrency: 8, userAgent: 'Version/15.0 Safari/605.1.15' } })
g.window = g
const nativeHasOwn = Object.hasOwn
Object.hasOwn = (o: object, k: PropertyKey) => nativeHasOwn(o, k)
const blobs: string[] = []
URL.createObjectURL = ((b: Blob) => { b.text().then(t => blobs.push(t)); return `blob:${blobs.length}` }) as any
const raw = (await import('maplibre-gl')).default
assert.equal(raw.getWorkerCount(), 3, 'Safari default')
await import('./maplibre.ts')
assert.equal(raw.getWorkerCount(), 1, 'one tile worker')
await new Promise(r => setTimeout(r, 50))
assert.ok(blobs.some(t => /^Object\.hasOwn\|\|/.test(t) && /importScripts\("blob:/.test(t)), 'worker gets Object.hasOwn')
console.log('maplibreVersion: passed')
