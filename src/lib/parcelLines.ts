// The parcel lines of a STAFF map, the exact way the Explore map gets them
// (owner 12/28: "These parcel lines should show up in auction staging the
// exact same way they show up on explore map").
//
// One source: the pre-built state tiles named by /api/regrid/config
// (lib/parcelSources). Each tile address carries its own signed 24-hour key,
// so a tile never needs the sign-in; the config is read with fetchWithAuth
// (which renews the sign-in) and read again 10 minutes before the keys end,
// and once a minute the committed map version of each state is checked. The
// staff editor used to draw its own admin-only live tile with the sign-in
// header read tile by tile and never renewed; it lost its lines.
//
// createParcelConfigFeed: one per page, however many editors are open.
// mountParcelLines: puts the sources on a map and keeps them current. Second
// line only: a tile that fails is asked for again, a few seconds apart and
// then once a minute, after renewing the config; onState('failed') when that
// did not help.
//
// The helpers of lib/parcelSources are handed in (types only here) so node
// runs the tests directly.
import type { ParcelSourcesConfig, ParcelSourceSpec, MapVersions } from './parcelSources'

export interface ParcelFeedDeps {
  /** GET /api/regrid/config; null when it could not be read. */
  readConfig: () => Promise<ParcelSourcesConfig | null>
  /** GET /api/regrid/map-versions; null when it could not be read. */
  readVersions: () => Promise<MapVersions | null>
  refreshDelayMs: (config: ParcelSourcesConfig, nowMs: number) => number | null
  withVersions: (config: ParcelSourcesConfig, versions: MapVersions) => ParcelSourcesConfig
  versionPollMs: number
  now: () => number
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (t: unknown) => void
  visible: () => boolean
  /** Calls back when the tab is looked at again; returns the un-listen. */
  onVisible: (fn: () => void) => () => void
}

export interface ParcelFeedListener {
  config: (config: ParcelSourcesConfig) => void
  /** The config has not been readable `failures` times in a row. */
  unreadable: (failures: number) => void
}

export interface ParcelConfigFeed {
  subscribe: (l: ParcelFeedListener) => () => void
  /** Read the config again now (one read however many maps ask at once). */
  renew: () => Promise<boolean>
}

/** Waits after a failed read or a failed tile: then every last-one. */
export const RETRY_WAITS_MS = [2000, 5000, 15000, 30000, 60000]
/** This many tries without lines: staff are told. */
export const FAILED_AFTER = 4
export const retryWaitMs = (attempt: number) => RETRY_WAITS_MS[Math.min(Math.max(attempt, 0), RETRY_WAITS_MS.length - 1)]
/** Two maps asking within this long share one read. */
const FRESH_MS = 3000

export function createParcelConfigFeed(d: ParcelFeedDeps): ParcelConfigFeed {
  const listeners = new Set<ParcelFeedListener>()
  let config: ParcelSourcesConfig | null = null
  let readAt = -Infinity
  let renewAt: number | null = null
  let failures = 0
  let reading: Promise<boolean> | null = null
  let timer: unknown = null
  let poll: unknown = null
  let unlisten: (() => void) | null = null

  const publish = () => { if (config) for (const l of Array.from(listeners)) l.config(config) }
  function schedule(ms: number | null) {
    if (timer !== null) d.clearTimer(timer)
    timer = null
    renewAt = ms === null ? null : d.now() + ms
    if (ms !== null && listeners.size) timer = d.setTimer(() => { timer = null; void renew() }, ms)
  }
  function renew(): Promise<boolean> {
    if (reading) return reading
    if (config && d.now() - readAt < FRESH_MS) return Promise.resolve(true)
    reading = (async () => {
      let next: ParcelSourcesConfig | null = null
      try { next = await d.readConfig() } catch { /* the next try */ }
      reading = null
      if (next) {
        config = next
        readAt = d.now()
        failures = 0
        schedule(d.refreshDelayMs(next, d.now()))
        publish()
        return true
      }
      schedule(retryWaitMs(failures++))
      for (const l of Array.from(listeners)) l.unreadable(failures)
      return false
    })()
    return reading
  }
  function startPoll() { poll = d.setTimer(() => { void pollVersions().finally(() => { if (listeners.size) startPoll() }) }, d.versionPollMs) }
  async function pollVersions() {
    if (!config || !config.state_tiles?.url_template_versioned || !d.visible()) return
    try {
      const v = await d.readVersions()
      if (!v || !config) return
      const next = d.withVersions(config, v)
      if (next !== config) { config = next; publish() }
    } catch { /* the next poll */ }
  }

  function subscribe(l: ParcelFeedListener): () => void {
    listeners.add(l)
    if (listeners.size === 1) {
      startPoll()
      unlisten = d.onVisible(() => {
        // a computer asleep past the time: the timer fires late
        if (renewAt !== null && d.now() >= renewAt) void renew()
        else void pollVersions()
      })
      if (config && renewAt !== null && d.now() < renewAt) schedule(renewAt - d.now())
      else void renew()
    } else if (!config) void renew()
    if (config) l.config(config)
    return () => {
      if (!listeners.delete(l) || listeners.size) return
      if (timer !== null) d.clearTimer(timer)
      if (poll !== null) d.clearTimer(poll)
      timer = poll = null
      unlisten?.()
      unlisten = null
    }
  }
  return { subscribe, renew }
}

export type LinesState = 'ok' | 'failed'

export interface MountDeps {
  feed: ParcelConfigFeed
  specs: (config: ParcelSourcesConfig) => ParcelSourceSpec[]
  isParcelSource: (id: string) => boolean
  /** lib/parcelSources refreshParcelSourceTiles: new addresses in place; false = other sources. */
  refreshTiles: (map: any, prev: ParcelSourcesConfig, next: ParcelSourcesConfig) => boolean
  /** Adds the layers of these sources (the sources are on the map already). */
  addLayers: (specs: ParcelSourceSpec[]) => void
  onState: (state: LinesState) => void
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (t: unknown) => void
  visible: () => boolean
}

/** How long after a retry the map is looked at for "did they all come?". */
const SETTLE_MS = 3000

export function mountParcelLines(map: any, d: MountDeps): () => void {
  let config: ParcelSourcesConfig | null = null
  let stopped = false
  let state: LinesState = 'ok'
  let attempt = 0
  let timer: unknown = null
  // source id -> tiles that failed and were not asked for again yet
  const failed = new Map<string, Map<string, { x: number; y: number; z: number }>>()

  const set = (next: LinesState) => { if (state !== next) { state = next; d.onState(next) } }
  const addresses = (c: ParcelSourcesConfig) => d.specs(c).map((s) => `${s.id} ${s.source.tiles}`).join('\n')
  const wait = (fn: () => void, ms: number) => { timer = d.setTimer(() => { timer = null; if (!stopped) fn() }, ms) }

  function add(c: ParcelSourcesConfig) {
    const specs = d.specs(c)
    for (const s of specs) if (!map.getSource(s.id)) map.addSource(s.id, s.source)
    d.addLayers(specs)
  }
  function removeAll() {
    const style = map.getStyle()
    for (const l of style?.layers || []) if (d.isParcelSource(l.source)) map.removeLayer(l.id)
    for (const id of Object.keys(style?.sources || {})) if (d.isParcelSource(id)) map.removeSource(id)
  }
  function onConfig(next: ParcelSourcesConfig) {
    if (stopped) return
    const prev = config
    config = next
    try {
      if (!prev) add(next)
      else if (addresses(prev) === addresses(next)) return
      else {
        failed.clear() // every tile on screen is asked for at its new address
        if (!d.refreshTiles(map, prev, next)) { removeAll(); add(next) }
      }
      if (state === 'failed' && timer === null) wait(settle, SETTLE_MS) // the config came back
    } catch { /* the map is being taken down */ }
  }
  function onError(e: any) {
    if (stopped || !e?.sourceId || !d.isParcelSource(e.sourceId)) return
    const c = e.tile?.tileID?.canonical
    if (!failed.has(e.sourceId)) failed.set(e.sourceId, new Map())
    if (c) failed.get(e.sourceId)!.set(`${c.z}/${c.x}/${c.y}`, { x: c.x, y: c.y, z: c.z })
    if (timer === null) wait(() => { void retry() }, retryWaitMs(attempt))
  }
  async function retry() {
    if (!d.visible()) { wait(() => { void retry() }, retryWaitMs(attempt)); return }
    attempt++
    if (attempt >= FAILED_AFTER) set('failed')
    await d.feed.renew() // a new key when the old one is refused; new addresses clear `failed`
    if (stopped) return
    const again = Array.from(failed)
    failed.clear()
    for (const [id, tiles] of again) {
      try { if (tiles.size && map.getSource(id)) map.refreshTiles(id, Array.from(tiles.values())) } catch { /* gone */ }
    }
    if (timer === null) wait(settle, SETTLE_MS)
  }
  function settle() {
    if (failed.size) { wait(() => { void retry() }, retryWaitMs(attempt)); return }
    let loaded = !!config
    try { if (config) loaded = d.specs(config).every((s) => !map.getSource(s.id) || map.isSourceLoaded(s.id)) } catch { /* gone */ }
    if (!loaded) { wait(settle, SETTLE_MS); return }
    attempt = 0
    set('ok')
  }

  map.on('error', onError)
  const off = d.feed.subscribe({
    config: onConfig,
    unreadable: (n) => { if (!stopped && !config && n >= FAILED_AFTER) set('failed') },
  })
  return () => {
    stopped = true
    off()
    if (timer !== null) d.clearTimer(timer)
    try { map.off('error', onError) } catch { /* gone */ }
  }
}
