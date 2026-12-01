/**
 * Paid Esri imagery: one basemap session per browser page run (owner 11/30).
 *
 * The backend (POST /api/map/basemap-session) starts an Esri Basemap Styles
 * session with the account's API key and hands back a session token. The
 * key never reaches the browser. Esri: one session = one user of one
 * application run, up to 12 h, unlimited tiles; a reload is a new run.
 *
 * How the token reaches the tiles: the imagery source keeps a token-free
 * tile URL, and MapLibre's `transformRequest` (esriTransformRequest) adds
 * `token=` to each paid tile request at fetch time. A refresh therefore only
 * swaps the token in memory — loaded tiles stay, nothing flashes — and the
 * token is never in the style, a saved URL or a log line.
 *
 * Fallback (flag off on the server, call failed, budget reached, session
 * expired and could not be renewed): today's keyless World Imagery, or the
 * URL the server sends.
 *
 * Signed-in first load (owner 12/1, full compliance): a signed-in user's map
 * must not pull current imagery from the keyless host while the paid session
 * is on its way. start({ waitForPaid: true }) puts the manager in 'pending'
 * — the tile template is PENDING_IMAGERY_TILE_URL, which the browser side
 * answers locally with a see-through tile (no network) — until the session
 * call settles or `firstWaitMs` (4 s; 6 s while the call is still in
 * flight) passes. Then: paid tiles, or today's
 * keyless imagery exactly as before (the map is never left blank), and a
 * later successful retry still switches to paid. Signed-out visitors start
 * with waitForPaid false: keyless at once, as before.
 *
 * Pure logic, no DOM/maplibre imports: run `node src/lib/esriImagery.test.ts`.
 */

export const KEYLESS_IMAGERY_TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
export const KEYLESS_IMAGERY_ATTRIBUTION = '&copy; Esri, Maxar, Earthstar Geographics'
/** Placeholder template while a signed-in user's paid session is on its
 *  way. Never fetched over the network: esriImageryClient registers this
 *  protocol with MapLibre and answers every tile with a transparent image,
 *  so the map shows its own background until the real imagery arrives. */
export const PENDING_IMAGERY_PROTOCOL = 'gg-imagery-pending'
export const PENDING_IMAGERY_TILE_URL = `${PENDING_IMAGERY_PROTOCOL}://tile/{z}/{y}/{x}`
/** Longest a signed-in first load waits for the paid session before it
 *  shows today's keyless imagery. */
export const FIRST_WAIT_MS = 4_000
/** Extra wait, once, when the session call is still in flight at the 4 s
 *  cap. A cold Explore Map load keeps the page busy for seconds, so an
 *  answer the server sent in 0.3 s can sit unread past the cap; falling
 *  back then pulled ~30 keyless tiles and swapped to paid 0.7 s later
 *  (sandbox 12/1, 3 of 4 cold loads). */
export const FIRST_WAIT_GRACE_MS = 2_000
export const ESRI_ATTRIBUTION_HTML =
  'Powered by <a href="https://www.esri.com" target="_blank" rel="noopener">Esri</a>'

export type SessionResponse = {
  enabled: boolean
  mode?: 'esri' | 'fallback'
  reason?: string
  token?: string
  expires_at_ms?: number
  tiles?: string[]
  tile_size?: number
  attribution?: string
  attribution_html?: string
  wayback_enabled?: boolean
}

export type ImageryState = {
  /** 'pending' = signed-in first load, paid session not settled yet: the
   *  map shows no current imagery (and fetches none) for at most 4 s. */
  mode: 'esri' | 'fallback' | 'pending'
  /** Tile template WITHOUT any token. */
  tileUrl: string
  tileSize: number
  attribution: string
  waybackEnabled: boolean
}

type Timer = unknown
type Options = {
  fetchSession: (runId: string) => Promise<SessionResponse>
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => Timer
  clearTimer?: (t: Timer) => void
  runId?: string
  /** Ask for a new session this long before the old one ends. */
  refreshMarginMs?: number
  /** After a failed refresh while the token is still valid. */
  retryMs?: number
  /** Longest a waitForPaid start shows no imagery before falling back. */
  firstWaitMs?: number
}

export function newRunId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, '')
  let s = ''
  for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16)
  return s
}

/** Prefix of a tile template up to its first placeholder: every tile URL
 *  built from the template starts with it. */
function templatePrefix(template: string): string {
  const i = template.indexOf('{')
  return i >= 0 ? template.slice(0, i) : template
}

/** The tile template a map's current-imagery source should use for state
 *  `s`: the paid template, the local placeholder while a signed-in user's
 *  session is on its way, or the page's own keyless `fallback`. */
export function tileUrlForMap(s: ImageryState, fallback: string): string {
  return s.mode === 'fallback' ? fallback : s.tileUrl
}

export function addToken(url: string, token: string): string {
  if (/[?&]token=/.test(url)) return url
  return url + (url.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(token)
}

export class ImagerySessionManager {
  private opts: Required<Omit<Options, 'runId'>> & { runId: string }
  private token: string | null = null
  private expiresAt = 0
  private st: ImageryState = {
    mode: 'fallback', tileUrl: KEYLESS_IMAGERY_TILE_URL, tileSize: 256,
    attribution: KEYLESS_IMAGERY_ATTRIBUTION, waybackEnabled: true,
  }
  private inflight: Promise<void> | null = null
  private timer: Timer | null = null
  private listeners = new Set<(s: ImageryState) => void>()
  private started = false
  private disposed = false
  private failedCalls = 0
  private waitTimer: Timer | null = null

  constructor(o: Options) {
    this.opts = {
      fetchSession: o.fetchSession,
      now: o.now ?? (() => Date.now()),
      setTimer: o.setTimer ?? ((fn, ms) => setTimeout(fn, ms)),
      clearTimer: o.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>)),
      runId: o.runId ?? newRunId(),
      refreshMarginMs: o.refreshMarginMs ?? 10 * 60_000,
      retryMs: o.retryMs ?? 60_000,
      firstWaitMs: o.firstWaitMs ?? FIRST_WAIT_MS,
    }
  }

  get runId(): string { return this.opts.runId }

  state(): ImageryState { return this.st }

  /** True while a paid session token is usable. */
  hasValidToken(): boolean {
    return this.st.mode === 'esri' && !!this.token && this.opts.now() < this.expiresAt
  }

  /** Start once per page run; later calls return the same promise/no-op.
   *  `waitForPaid` (signed-in user): show no current imagery until the
   *  session call settles or firstWaitMs passes, instead of keyless tiles. */
  start(o: { waitForPaid?: boolean } = {}): Promise<void> {
    if (this.started) return this.inflight ?? Promise.resolve()
    this.started = true
    if (o.waitForPaid) {
      this.set({ ...this.st, mode: 'pending', tileUrl: PENDING_IMAGERY_TILE_URL, attribution: '' })
      let graced = false
      const onCap = () => {
        this.waitTimer = null
        if (this.inflight && !graced && this.st.mode === 'pending') {
          graced = true
          this.waitTimer = this.opts.setTimer(onCap, FIRST_WAIT_GRACE_MS)
          return
        }
        this.stopWaiting()
      }
      this.waitTimer = this.opts.setTimer(onCap, this.opts.firstWaitMs)
    }
    return this.fetchNow()
  }

  /** End a 'pending' wait now with today's keyless imagery (time limit
   *  reached, call failed, or the user turned out to be signed out). The
   *  session call keeps going; a later success still switches to paid. */
  stopWaiting(): void {
    if (this.waitTimer != null) { this.opts.clearTimer(this.waitTimer); this.waitTimer = null }
    if (this.st.mode === 'pending' && !this.disposed) this.fallback()
  }

  subscribe(fn: (s: ImageryState) => void): () => void {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }

  isPaidTileUrl(url: string): boolean {
    return this.st.mode === 'esri' && url.startsWith(templatePrefix(this.st.tileUrl))
  }

  /** MapLibre transformRequest: adds the CURRENT token to paid tiles only. */
  transformRequest = (url: string, resourceType?: string): { url: string } | undefined => {
    if (resourceType && resourceType !== 'Tile') return undefined
    if (!this.token || !this.isPaidTileUrl(url)) return undefined
    return { url: addToken(url, this.token) }
  }

  /** Page became visible again: renew at once if the token ended (or is
   *  about to) while the tab was hidden and timers were throttled. */
  onVisible(): void {
    if (!this.started || this.disposed) return
    if (this.st.mode === 'esri' && this.opts.now() >= this.expiresAt - this.opts.refreshMarginMs) {
      void this.fetchNow()
    }
  }

  dispose(): void {
    this.disposed = true
    if (this.timer != null) this.opts.clearTimer(this.timer)
    this.timer = null
    if (this.waitTimer != null) this.opts.clearTimer(this.waitTimer)
    this.waitTimer = null
    this.listeners.clear()
  }

  private set(next: ImageryState): void {
    const prev = this.st
    this.st = next
    if (prev.mode !== next.mode || prev.tileUrl !== next.tileUrl || prev.attribution !== next.attribution
        || prev.waybackEnabled !== next.waybackEnabled) {
      for (const fn of Array.from(this.listeners)) {
        try { fn(next) } catch { /* a listener must never break the manager */ }
      }
    }
  }

  private schedule(ms: number): void {
    if (this.disposed) return
    if (this.timer != null) this.opts.clearTimer(this.timer)
    this.timer = this.opts.setTimer(() => { this.timer = null; void this.fetchNow() }, Math.max(1_000, ms))
  }

  private fallback(r?: SessionResponse): void {
    if (this.waitTimer != null) { this.opts.clearTimer(this.waitTimer); this.waitTimer = null }
    this.token = null
    this.expiresAt = 0
    this.set({
      mode: 'fallback',
      tileUrl: r?.tiles?.[0] || KEYLESS_IMAGERY_TILE_URL,
      tileSize: 256,
      attribution: KEYLESS_IMAGERY_ATTRIBUTION,
      waybackEnabled: r?.wayback_enabled ?? this.st.waybackEnabled,
    })
  }

  private fetchNow(): Promise<void> {
    if (this.inflight) return this.inflight
    const p = (async () => {
      let r: SessionResponse | null = null
      try {
        r = await this.opts.fetchSession(this.opts.runId)
      } catch {
        r = null
      }
      if (this.disposed) return
      const now = this.opts.now()
      if (r && r.enabled && r.mode === 'esri' && r.token && r.tiles?.[0]
          && typeof r.expires_at_ms === 'number' && r.expires_at_ms > now) {
        if (this.waitTimer != null) { this.opts.clearTimer(this.waitTimer); this.waitTimer = null }
        this.failedCalls = 0
        this.token = r.token
        this.expiresAt = r.expires_at_ms
        this.set({
          mode: 'esri',
          tileUrl: r.tiles[0],
          tileSize: r.tile_size || 256,
          attribution: r.attribution_html || `${ESRI_ATTRIBUTION_HTML} | ${r.attribution || ''}`,
          waybackEnabled: r.wayback_enabled ?? true,
        })
        this.schedule(this.expiresAt - this.opts.refreshMarginMs - now)
        return
      }
      if (r && r.enabled === false) {
        // The server said no (flag off, budget, limits): today's imagery.
        this.fallback(r)
        return
      }
      // Network/server failure. Keep a still-valid token and retry later;
      // an ended one means fallback until a retry succeeds.
      if (this.hasValidToken()) {
        this.schedule(Math.min(this.opts.retryMs, Math.max(1_000, this.expiresAt - now)))
      } else {
        // Still on the signed-in first-load wait: show today's imagery now
        // rather than a blank map (the retry below can still switch to paid).
        if (this.st.mode === 'esri' || this.st.mode === 'pending') this.fallback()
        // A call that failed outright (network, time limit). The server
        // keeps the session it may already have started for this run, so
        // asking again costs nothing: the first few retries come quickly
        // (10 s), then once a minute (retryMs) — not every 5 minutes, which
        // left a map on keyless imagery for minutes after a short outage
        // (sandbox 12/1: session call unblocked at 40 s, still keyless at 65 s).
        if (r === null) {
          this.failedCalls += 1
          this.schedule(this.failedCalls <= 3 ? 10_000 : this.opts.retryMs)
        }
      }
    })().finally(() => { this.inflight = null })
    this.inflight = p
    return p
  }
}
