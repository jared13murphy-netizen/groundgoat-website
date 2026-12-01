/**
 * Paid Esri imagery session manager (owner 11/30). No harness in this repo:
 *   node src/lib/esriImagery.test.ts
 */
import assert from 'node:assert/strict'
import {
  ImagerySessionManager, KEYLESS_IMAGERY_TILE_URL, PENDING_IMAGERY_TILE_URL, addToken, tileUrlForMap,
  type SessionResponse,
} from './esriImagery.ts'

const PAID = 'https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
const H = 3600_000

type Deferred = { promise: Promise<SessionResponse>; resolve: (r: SessionResponse) => void; reject: (e: Error) => void }
function deferred(): Deferred {
  let resolve!: (r: SessionResponse) => void
  let reject!: (e: Error) => void
  const promise = new Promise<SessionResponse>((a, b) => { resolve = a; reject = b })
  return { promise, resolve, reject }
}
const flush = () => new Promise(r => setImmediate(r))

function harness(responses: Array<SessionResponse | Error | Deferred>) {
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
      if ('promise' in r) return r.promise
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

  // 4. Call fails at start: map keeps today's imagery, a retry later.
  {
    const h = harness([new Error('network'), esri('tok9', 1_000_000 + 13 * H)])
    await h.m.start()
    assert.equal(h.m.state().tileUrl, KEYLESS_IMAGERY_TILE_URL)
    assert.equal(h.timers.length, 1)
    await h.advance(10_000)
    assert.equal(h.calls.length, 2)
    assert.equal(h.m.state().mode, 'esri')
  }

  // 4b. Outage: three retries 10 s apart, then once a minute; the first
  //     success after it ends switches to paid.
  {
    const h = harness([new Error('n1'), new Error('n2'), new Error('n3'), new Error('n4'), new Error('n5'), esri('tokB', 1_000_000 + 13 * H)])
    await h.m.start()
    await h.advance(10_000); await h.advance(10_000); await h.advance(10_000)
    assert.equal(h.calls.length, 4)
    await h.advance(59_999)
    assert.equal(h.calls.length, 4)
    await h.advance(1)
    assert.equal(h.calls.length, 5)
    await h.advance(60_000)
    assert.equal(h.calls.length, 6)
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

  // ---- Signed-in first load (owner 12/1): no keyless current imagery while
  //      the paid session is on its way.
  const PAGE_KEYLESS = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
  const isKeyless = (u: string) => u.includes('server.arcgisonline.com')

  // 8. Signed in + session pending: the map is handed NO keyless URL; the
  //    session answers in time: paid URL, and the keyless one is never used.
  {
    const d = deferred()
    const h = harness([d])
    const urls: string[] = []
    h.m.subscribe(s => urls.push(tileUrlForMap(s, PAGE_KEYLESS)))
    const started = h.m.start({ waitForPaid: true })
    assert.equal(h.m.state().mode, 'pending')
    assert.equal(tileUrlForMap(h.m.state(), PAGE_KEYLESS), PENDING_IMAGERY_TILE_URL)
    assert.ok(!isKeyless(tileUrlForMap(h.m.state(), PAGE_KEYLESS)))
    assert.ok(!PENDING_IMAGERY_TILE_URL.startsWith('http'))       // answered locally, no network
    assert.equal(h.m.state().attribution, '')
    await h.advance(3_000)                                          // under the 4 s cap: still waiting
    assert.equal(h.m.state().mode, 'pending')
    d.resolve(esri('tok1', h.now() + 12 * H))
    await started
    assert.equal(h.m.state().mode, 'esri')
    assert.equal(tileUrlForMap(h.m.state(), PAGE_KEYLESS), PAID)
    await h.advance(10_000)                                         // the cap timer is gone
    assert.equal(h.m.state().mode, 'esri')
    assert.ok(urls.every(u => !isKeyless(u)), urls.join(','))
  }

  // 9. Session slower than 4 s (+2 s grace while in flight): keyless at the cap (never blank), then paid
  //    when the late answer arrives.
  {
    const d = deferred()
    const h = harness([d])
    const modes: string[] = []
    h.m.subscribe(s => modes.push(s.mode))
    const started = h.m.start({ waitForPaid: true })
    await h.advance(3_999)
    assert.equal(h.m.state().mode, 'pending')
    await h.advance(1)                                              // cap, call still in flight: one 2 s grace
    assert.equal(h.m.state().mode, 'pending')
    await h.advance(1_999)
    assert.equal(h.m.state().mode, 'pending')
    await h.advance(1)
    assert.equal(h.m.state().mode, 'fallback')
    assert.equal(tileUrlForMap(h.m.state(), PAGE_KEYLESS), PAGE_KEYLESS)
    d.resolve(esri('tok1', h.now() + 12 * H))
    await started
    assert.equal(h.m.state().mode, 'esri')
    assert.deepEqual(modes, ['pending', 'fallback', 'esri'])
  }

  // 10. Session call fails while waiting: keyless at once (no 4 s blank), and
  //     the quick retry still switches to paid.
  {
    const h = harness([new Error('network'), esri('tok2', 1_000_000 + 12 * H)])
    await h.m.start({ waitForPaid: true })
    assert.equal(h.m.state().mode, 'fallback')
    assert.equal(h.m.state().tileUrl, KEYLESS_IMAGERY_TILE_URL)
    await h.advance(10_000)
    assert.equal(h.calls.length, 2)
    assert.equal(h.m.state().mode, 'esri')
    await h.advance(60_000)                                         // stale cap timer changes nothing
    assert.equal(h.m.state().mode, 'esri')
  }

  // 11. Server says off/fallback while waiting: today's imagery at once.
  {
    const h = harness([{ enabled: false, mode: 'fallback', reason: 'flag_off' }])
    await h.m.start({ waitForPaid: true })
    assert.equal(h.m.state().mode, 'fallback')
    assert.equal(tileUrlForMap(h.m.state(), PAGE_KEYLESS), PAGE_KEYLESS)
    assert.equal(h.timers.length, 0)
  }

  // 12. A valid session already held (moving between maps in one page run):
  //     paid at once, no wait, no second call.
  {
    const h = harness([esri('tok1', 1_000_000 + 12 * H)])
    await h.m.start({ waitForPaid: true })
    assert.equal(h.m.state().mode, 'esri')
    await h.m.start({ waitForPaid: true })                          // a second map
    assert.equal(h.calls.length, 1)
    assert.equal(tileUrlForMap(h.m.state(), PAGE_KEYLESS), PAID)
  }

  // 13. Signed out (no wait): keyless at once, exactly as before.
  {
    const d = deferred()
    const h = harness([d])
    const started = h.m.start({ waitForPaid: false })
    assert.equal(h.m.state().mode, 'fallback')
    assert.equal(tileUrlForMap(h.m.state(), PAGE_KEYLESS), PAGE_KEYLESS)
    d.resolve({ enabled: false, mode: 'fallback' })
    await started
    assert.equal(h.m.state().mode, 'fallback')
  }

  // 14. stopWaiting (e.g. sign-in turned out missing): keyless now; dispose
  //     while waiting leaves no timers.
  {
    const d = deferred()
    const h = harness([d])
    void h.m.start({ waitForPaid: true })
    h.m.stopWaiting()
    assert.equal(h.m.state().mode, 'fallback')
    const d2 = deferred()
    const h2 = harness([d2])
    void h2.m.start({ waitForPaid: true })
    h2.m.dispose()
    assert.equal(h2.timers.length, 0)
    await flush()
  }
}

assert.equal(addToken('https://a/b', 't k'), 'https://a/b?token=t%20k')
assert.equal(addToken('https://a/b?f=1', 't'), 'https://a/b?f=1&token=t')
assert.equal(addToken('https://a/b?token=x', 't'), 'https://a/b?token=x')

main().then(() => console.log('esriImagery: ok'), (e) => { console.error(e); process.exit(1) })
