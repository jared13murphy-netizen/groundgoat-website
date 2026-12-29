// Map layer animations must never keep a map from going idle while their layer
// is hidden (12/29). Run: node src/lib/mapAnimation.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { animateMapLayers } from './mapAnimation.ts'

// One turn of `tick()` = one browser frame. The fake map does what MapLibre
// does: a style change repaints and fires 'styledata'; 'idle' fires only after
// a repaint that left nothing to draw.
let queue: { id: number; fn: (t: number) => void }[] = [], ids = 0, now = 0
const g = globalThis as any
g.requestAnimationFrame = (fn: any) => { queue.push({ id: ++ids, fn }); return ids }
g.cancelAnimationFrame = (id: number) => { queue = queue.filter((q) => q.id !== id) }

class FakeMap {
  ls: Record<string, { fn: any; once: boolean }[]> = {}
  vis: Record<string, string> = {}
  dirty = false; repaint = false; loading = 0; idles = 0; paints = 0
  on(t: string, fn: any) { (this.ls[t] ||= []).push({ fn, once: false }) }
  once(t: string, fn: any) { (this.ls[t] ||= []).push({ fn, once: true }) }
  off(t: string, fn: any) { this.ls[t] = (this.ls[t] || []).filter((l) => l.fn !== fn) }
  fire(t: string) { for (const l of [...(this.ls[t] || [])]) { if (l.once) this.off(t, l.fn); l.fn() } }
  getLayer(id: string) { return id in this.vis ? { id } : undefined }
  getLayoutProperty(id: string) { return this.vis[id] }
  setVis(id: string, v: string) { this.vis[id] = v; this.dirty = true; this.fire('styledata') }
  paint() { this.paints++; this.dirty = true; this.fire('styledata') }
  triggerRepaint() { this.repaint = true }
  render() {
    if (this.loading > 0) { this.loading--; return }
    if (this.dirty) { this.dirty = false; this.repaint = true; return }
    if (this.repaint) { this.repaint = false; this.idles++; this.fire('idle') }
  }
}
const run = (map: FakeMap, frames: number) => {
  for (let i = 0; i < frames; i++) { now += 16; const q = queue; queue = []; q.forEach((f) => f.fn(now)); map.render() }
}

// 2D with a "today" auction: the pulse layer exists but is hidden -> the map
// goes idle, nothing is painted and no frame loop is left running.
const map = new FakeMap()
map.vis = { pulse: 'none' }; map.loading = 5
const stop = animateMapLayers(map, ['pulse'], () => map.paint())
run(map, 60)
assert.equal(map.idles, 1)
assert.equal(map.paints, 0)
assert.equal(queue.length, 0)
// 3D: shown -> it pulses once per frame (one loop only).
map.setVis('pulse', 'visible')
run(map, 30)
assert.equal(map.paints, 30)
assert.equal(queue.length, 1)
// A second animation on the same map starts although the first keeps it busy.
map.vis.ring = 'visible'
let ring = 0
const stopRing = animateMapLayers(map, ['ring'], () => { ring++ })
run(map, 10)
assert.equal(ring, 10)
stopRing()
// Back to 2D: stops, and the map goes idle again.
map.setVis('pulse', 'none')
const [paints, idles] = [map.paints, map.idles]
run(map, 10)
assert.deepEqual([map.paints, map.idles > idles, queue.length], [paints, true, 0])
// stop() ends it for good.
stop()
map.setVis('pulse', 'visible'); run(map, 10)
assert.equal(map.paints, paints)

// A layer visible from the start still waits for the first idle.
const early = new FakeMap()
early.vis = { live: 'visible' }; early.loading = 20
animateMapLayers(early, ['live'], () => early.paint())
run(early, 20)
assert.deepEqual([early.paints, early.idles], [0, 0])
run(early, 20)
assert.ok(early.idles === 1 && early.paints > 10)

// Reduced motion: no loop, no repaint, and the map is left alone.
g.window = { matchMedia: (q: string) => ({ matches: /prefers-reduced-motion: reduce/.test(q) }) }
const calm = new FakeMap()
calm.vis = { live: 'visible' }; queue = []
animateMapLayers(calm, ['live'], () => calm.paint())()
run(calm, 20)
assert.deepEqual([calm.paints, calm.idles, queue.length], [0, 0, 0])
delete g.window

// General rule: no other file drives map paint from its own frame loop. (Loops
// are written `raf = requestAnimationFrame(`; a one-shot call is fine.)
const files = execSync("git ls-files 'src/*.ts' 'src/*.tsx'", { encoding: 'utf8' }).trim().split('\n')
const own = files.filter((f) => !/\.test\.m?ts$/.test(f) && f !== 'src/lib/mapAnimation.ts').filter((f) => {
  const s = readFileSync(f, 'utf8')
  return /maplibre/.test(s) && /\b\w*(raf|anim)\w*\s*=\s*(window\.)?requestAnimationFrame\(/i.test(s)
})
assert.deepEqual(own, [], 'use animateMapLayers (src/lib/mapAnimation.ts)')
for (const [f, id] of [['components/map/ExploreMap.tsx', "['today-pin-pulse']"], ['components/map/MailingsPanel.tsx', '[LINE]'], ['app/admin/command-center/page.tsx', "['cc_live_pulse1', 'cc_live_pulse2']"]]) {
  assert.ok(readFileSync(new URL('../' + f, import.meta.url), 'utf8').includes(id), f)
}
console.log('mapAnimation: all passed')
