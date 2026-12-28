// Run: node src/lib/parcelLines.test.mts
// Staff parcel lines come the exact way the Explore map's do (owner 12/28):
// signed state tiles from /api/regrid/config, renewed before the keys end.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createParcelConfigFeed, mountParcelLines, FAILED_AFTER, RETRY_WAITS_MS } from './parcelLines.ts'
import {
  parcelSourceSpecs, isParcelSourceId, refreshParcelSourceTiles, parcelConfigRefreshDelayMs, withMapVersions,
} from './parcelSources.ts'
import { hasUnsavedWork, setUnsavedWork } from './unsavedWork.ts'

const SRC = join(import.meta.dirname, '..')
const H = 3600_000

function world() {
  let t = 1_800_000_000_000
  let timers: { at: number; fn: () => void; id: number }[] = []
  let ids = 0
  const w = {
    reads: 0, versionReads: 0, down: false, visible: true, key: 0, versions: null as any, wake: [] as (() => void)[],
    timers: () => timers.length,
    now: () => t,
    setTimer: (fn: () => void, ms: number) => { timers.push({ at: t + ms, fn, id: ++ids }); return ids },
    clearTimer: (id: any) => { timers = timers.filter((x) => x.id !== id) },
    advance: async (ms: number) => {
      const end = t + ms
      for (;;) {
        for (let i = 0; i < 8; i++) await Promise.resolve()
        timers.sort((a, b) => a.at - b.at)
        if (!timers[0] || timers[0].at > end) break
        const n = timers.shift()!
        t = Math.max(t, n.at)
        n.fn()
      }
      t = end
    },
    config: () => ({
      state_tiles: {
        url_template: 'https://a/ptiles/{st}/{z}/{x}/{y}.mvt?{token}',
        url_template_versioned: 'https://a/ptiles/{archive}/{z}/{x}/{y}.mvt?{token}',
        expires_at: Math.floor(t / 1000) + 24 * 3600,
        states: { in: { token: `k=${++w.key}`, version: 1, archive: 'in-v1' }, il: { token: `k=${w.key}`, version: 1, archive: 'il-v1' } },
      },
    }),
  }
  const feed = createParcelConfigFeed({
    readConfig: async () => { w.reads++; return w.down ? null : (w.config() as any) },
    readVersions: async () => { w.versionReads++; return w.versions },
    refreshDelayMs: parcelConfigRefreshDelayMs, withVersions: withMapVersions, versionPollMs: 60_000,
    now: w.now, setTimer: w.setTimer, clearTimer: w.clearTimer, visible: () => w.visible,
    onVisible: (fn) => { w.wake.push(fn); return () => { w.wake = w.wake.filter((x) => x !== fn) } },
  })
  function map() {
    const m: any = {
      sources: {} as any, layers: [] as any[], asked: [] as any[], on: (_: string, fn: any) => { m.err = fn }, off: () => { m.err = null },
      getSource: (id: string) => m.sources[id], isSourceLoaded: () => true,
      addSource: (id: string, s: any) => { m.sources[id] = { ...s, setTiles(u: string[]) { this.tiles = u } } },
      getStyle: () => ({ sources: m.sources, layers: m.layers }), getLayer: () => undefined,
      removeLayer: (id: string) => { m.layers = m.layers.filter((l: any) => l.id !== id) },
      removeSource: (id: string) => { delete m.sources[id] },
      refreshTiles: (id: string, tiles: any[]) => { m.asked.push([id, tiles]); m.onAsk?.() },
      fail: (status: number) => m.err({ sourceId: 'parcels-in', error: { status }, tile: { tileID: { canonical: { z: 14, x: 4295, y: 6206 } } } }),
      states: [] as string[],
    }
    m.stop = mountParcelLines(m, {
      feed, specs: (c) => parcelSourceSpecs(c), isParcelSource: (id) => isParcelSourceId(id), refreshTiles: refreshParcelSourceTiles,
      addLayers: (specs) => { for (const s of specs) m.layers.push({ id: `${s.id}-line`, source: s.id }) },
      onState: (s) => m.states.push(s), setTimer: w.setTimer, clearTimer: w.clearTimer, visible: () => w.visible,
    })
    return m
  }
  return { w, feed, map }
}

{ // twelve editors, one read; the same addresses Explore uses; stopped = nothing left running
  const { w, map } = world()
  const maps = Array.from({ length: 12 }, map)
  await w.advance(1000)
  assert.equal(w.reads, 1)
  for (const m of maps) assert.deepEqual(m.sources['parcels-in'].tiles, ['https://a/ptiles/in-v1/{z}/{x}/{y}.mvt?k=1'])
  maps.forEach((m) => m.stop())
  assert.equal(w.timers(), 0)
  assert.equal(w.wake.length, 0)
}
{ // open for three days: a new key every day before the old one ends, never a gap
  const { w, map } = world()
  const m = map()
  await w.advance(23 * H)
  assert.equal(w.reads, 1)
  await w.advance(1 * H)
  assert.equal(w.reads, 2)
  assert.match(m.sources['parcels-in'].tiles[0], /k=2$/)
  await w.advance(48 * H)
  assert.match(m.sources['parcels-in'].tiles[0], /k=4$/)
  assert.deepEqual(m.states, [])
}
{ // the parcels moved to a newer map version: the lines move with them within a minute
  const { w, map } = world()
  const m = map()
  await w.advance(1000)
  w.versions = { in: { version: 2, archive: 'in-v2' } }
  await w.advance(60_000)
  assert.match(m.sources['parcels-in'].tiles[0], /\/in-v2\//)
  assert.match(m.sources['parcels-il'].tiles[0], /\/il-v1\//)
}
{ // a refused tile: new key, new address, no message
  const { w, map } = world()
  const m = map()
  await w.advance(10_000)
  m.fail(403)
  await w.advance(10_000)
  assert.match(m.sources['parcels-in'].tiles[0], /k=2$/)
  assert.deepEqual(m.states, [])
}
{ // tiles that keep failing: bounded asks, staff told, and it clears by itself
  const { w, map } = world()
  const m = map()
  await w.advance(10_000)
  let bad = true
  const again = () => { if (bad) m.fail(502) }
  m.onAsk = again
  const before = w.reads
  for (const id of ['parcels-in']) { const s = m.sources[id], set = s.setTiles; s.setTiles = function (u: string[]) { set.call(this, u); again() } }
  m.fail(502)
  await w.advance(H)
  assert.deepEqual(m.states, ['failed'])
  assert.ok(w.reads - before <= 66, `at most about one ask a minute (${w.reads - before} in an hour)`)
  w.visible = false
  const hidden = w.reads
  await w.advance(H)
  assert.ok(w.reads - hidden <= 1, 'a hidden tab does not keep asking')
  w.visible = true
  bad = false
  await w.advance(130_000)
  assert.deepEqual(m.states, ['failed', 'ok'])
}
{ // the config cannot be read when the editor opens: it keeps asking, then draws
  const { w, map } = world()
  w.down = true
  const m = map()
  await w.advance(RETRY_WAITS_MS.slice(0, FAILED_AFTER).reduce((a, b) => a + b) + 1000)
  assert.deepEqual(m.states, ['failed'])
  assert.deepEqual(Object.keys(m.sources), [])
  w.down = false
  await w.advance(70_000)
  assert.ok(m.sources['parcels-in'])
  assert.deepEqual(m.states, ['failed', 'ok'])
}
{ // unsaved work is known until its owner clears it
  const a = {}, b = {}
  setUnsavedWork(a, true); setUnsavedWork(b, true); setUnsavedWork(a, false)
  assert.equal(hasUnsavedWork(), true)
  setUnsavedWork(b, false)
  assert.equal(hasUnsavedWork(), false)
  assert.match(readFileSync(join(SRC, 'lib/fetchWithAuth.ts'), 'utf8'), /&& !hasUnsavedWork\(\)\) \{\s+window\.location\.href = '\/signin'/)
}
{ // no screen draws parcel lines its own way again
  for (const f of readdirSync(SRC, { recursive: true }) as string[]) {
    if (!/\.tsx?$/.test(f) || /\.test\./.test(f)) continue
    for (const line of readFileSync(join(SRC, f), 'utf8').split('\n')) if (line.includes('/api/tiles/parcels/')) {
      // the one read of ids and true outlines for Snap (lib/parcelOutlines): data, never a map source
      assert.ok(f.endsWith('TractMapEditor.tsx') && /await fetchWithAuth\(/.test(line), `${f} draws parcel lines its own way`)
    }
  }
  const ed = readFileSync(join(SRC, 'components/admin/TractMapEditor.tsx'), 'utf8')
  assert.match(ed, /mountParcelLines\(map/)
  assert.match(ed, /createParcelConfigFeed\(/)
}
console.log('ok - parcel lines')
