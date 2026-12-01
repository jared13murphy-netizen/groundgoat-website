/**
 * Paid Esri imagery session manager (owner 11/30). No harness in this repo:
 *   node src/lib/esriImagery.test.ts
 */
import assert from 'node:assert/strict'
import { ImagerySessionManager, KEYLESS_IMAGERY_TILE_URL, addToken, type SessionResponse } from './esriImagery.ts'

const PAID = 'https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
const H = 3600_000

function harness(responses: Array<SessionResponse | Error>) {
  let t = 1_000_000
  const timers: Array<{ at: number; fn: () => void; id: number }> = []
  let ids = 0
  const calls: string[] = []
  const m = new ImagerySessionManager({
    runId: 'run_test_0001',
    now: () => t,
    setTimer: (fn, ms) => { const id = ++ids; timers.push({ at: t + ms, fn, id }); return id },
    clearTimer: (id) => { const i = timers.findIndex(x => x.id === id); if (i >= 0) timers.splice(i, 1) },
    fetchSession: async (runId) => {
      calls.push(runId)
      const r = responses.shift()
      if (!r || r instanceof Error) throw r ?? new Error('no more')
      return r
    },
  })
  return {
    m, calls, timers,
    advance: async (ms: number) => {
      t += ms
      for (;;) {
        timers.sort((a, b) => a.at - b.at)
        const due = timers[0]
        if (!due || due.at > t) break
        timers.shift()
        due.fn()
        await new Promise(r => setImmediate(r))
      }
    },
    now: () => t,
  }
}

function esri(token: string, expires: number): SessionResponse {
  return {
    enabled: true, mode: 'esri', token, expires_at_ms: expires, tiles: [PAID], tile_size: 256,
    attribution: 'Powered by Esri | Esri, Maxar', wayback_enabled: true,
  }
}

async function main(): Promise<void> {
  // 1. Session arrives: paid template (no token in it), token only via transformRequest.
  {
    const h = harness([esri('tok1', 1_000_000 + 12 * H)])
    const changes: string[] = []
    h.m.subscribe(s => changes.push(`${s.mode}:${s.tileUrl}`))
    assert.equal(h.m.state().tileUrl, KEYLESS_IMAGERY_TILE_URL)    // before: today's imagery
    await h.m.start()
    await h.m.start()                                               // idempotent
    assert.equal(h.calls.length, 1)
    assert.equal(h.m.state().mode, 'esri')
    assert.equal(h.m.state().tileUrl, PAID)
    assert.ok(!h.m.state().tileUrl.includes('tok1'))
    assert.deepEqual(changes, [`esri:${PAID}`])
    const tile = PAID.replace('{z}', '10').replace('{y}', '5').replace('{x}', '7')
    assert.equal(h.m.transformRequest(tile, 'Tile')?.url, tile + '?token=tok1')
    assert.equal(h.m.transformRequest(KEYLESS_IMAGERY_TILE_URL.replace('{z}', '1'), 'Tile'), undefined)
    assert.equal(h.m.transformRequest('https://wayback.maptiles.arcgis.com/x/1/2/3', 'Tile'), undefined)
    assert.equal(h.m.transformRequest(tile, 'Style'), undefined)
    assert.equal(h.m.runId, 'run_test_0001')
  }

  // 2. Refresh 10 min before the end: new token, NO source change (no flash).
  {
    const end1 = 1_000_000 + 12 * H
    const h = harness([esri('tok1', end1), esri('tok2', end1 + 12 * H)])
    const changes: string[] = []
    h.m.subscribe(s => changes.push(s.mode))
    await h.m.start()
    await h.advance(12 * H - 11 * 60_000)
    assert.equal(h.calls.length, 1)
    await h.advance(2 * 60_000)
    assert.equal(h.calls.length, 2)
    const tile = PAID.replace('{z}', '1').replace('{y}', '1').replace('{x}', '1')
    assert.equal(h.m.transformRequest(tile, 'Tile')?.url, tile + '?token=tok2')
    assert.deepEqual(changes, ['esri'])                             // only the first arrival
  }

  // 3. Server says off/budget: today's imagery, or the URL the server sends; no retry loop.
  {
    const h = harness([{ enabled: false, mode: 'fallback', reason: 'daily_budget', tiles: ['https://alt/{z}/{y}/{x}'] }])
    await h.m.start()
    assert.equal(h.m.state().mode, 'fallback')
    assert.equal(h.m.state().tileUrl, 'https://alt/{z}/{y}/{x}')
    assert.equal(h.timers.length, 0)
    assert.equal(h.m.transformRequest('https://alt/1/2/3', 'Tile'), undefined)
  }

  // 4. Call fails at start: map keeps today's imagery, one slow retry later.
  {
    const h = harness([new Error('network'), esri('tok9', 1_000_000 + 13 * H)])
    await h.m.start()
    assert.equal(h.m.state().tileUrl, KEYLESS_IMAGERY_TILE_URL)
    assert.equal(h.timers.length, 1)
    await h.advance(5 * 60_000)
    assert.equal(h.calls.length, 2)
    assert.equal(h.m.state().mode, 'esri')
  }

  // 5. Refresh fails while the token is still valid: keep it, retry; after it
  //    ends with no renewal, fall back (one source change).
  {
    const end1 = 1_000_000 + 12 * H
    const h = harness([esri('tok1', end1), new Error('x'), new Error('x'), new Error('x'),
      new Error('x'), new Error('x'), new Error('x'), new Error('x'), new Error('x'), new Error('x'),
      new Error('x'), new Error('x'), new Error('x')])
    const modes: string[] = []
    h.m.subscribe(s => modes.push(s.mode))
    await h.m.start()
    await h.advance(12 * H - 10 * 60_000)                          // first refresh fails
    assert.equal(h.m.state().mode, 'esri')
    for (let i = 0; i < 12; i++) await h.advance(60_000)
    assert.equal(h.m.state().mode, 'fallback')
    assert.deepEqual(modes, ['esri', 'fallback'])
  }

  // 6. Back from a hidden tab after the end: renew at once.
  {
    const end1 = 1_000_000 + 1 * H
    const h = harness([esri('tok1', end1), esri('tok2', end1 + 12 * H)])
    await h.m.start()
    h.timers.length = 0                                             // throttled background timers never ran
    await h.advance(2 * H)
    h.m.onVisible()
    await new Promise(r => setImmediate(r))
    assert.equal(h.calls.length, 2)
    assert.equal(h.m.state().mode, 'esri')
  }

  // 7. A listener that throws never breaks the manager; dispose stops timers.
  {
    const h = harness([esri('tok1', 1_000_000 + 12 * H)])
    h.m.subscribe(() => { throw new Error('boom') })
    await h.m.start()
    assert.equal(h.m.state().mode, 'esri')
    h.m.dispose()
    assert.equal(h.timers.length, 0)
  }
}

assert.equal(addToken('https://a/b', 't k'), 'https://a/b?token=t%20k')
assert.equal(addToken('https://a/b?f=1', 't'), 'https://a/b?f=1&token=t')
assert.equal(addToken('https://a/b?token=x', 't'), 'https://a/b?token=x')

main().then(() => console.log('esriImagery: ok'), (e) => { console.error(e); process.exit(1) })
