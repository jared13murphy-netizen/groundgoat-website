// Goat Search: one search at a time, and no wasted map downloads.
//
// Owner incident 12/19: an Android phone sent "Farmland" 11 times in under
// half a second. The "a search is already running" guard was React state,
// which only changes after the next render, so every trigger before that
// render got through. Each of the 11 answers wiped the map and downloaded
// every farm tract again (7.8 MB each); the map sat empty ~2 minutes. The
// website had the same weak guard.
//
// The fix, shared by MapChatPanel and ExploreMap (the app has the same file
// in src/lib/goatSearchLock.js):
//   - a lock taken the instant Send is pressed (plain variable, no render
//     needed) and let go when the answer or an error comes back;
//   - a search id made at that same instant and sent with the search (and
//     re-sent on the silent retry), plus which platform asked — see the
//     server contract in the backend's fix/goat-search-repeat branch;
//   - an abort "slot" for the map downloads a search starts, so a newer
//     search or a clear stops them instead of letting them finish and be
//     thrown away.

export type GoatPlatform = 'web' | 'ios' | 'android'

/** What the server accepts as a search id (anything else is ignored). */
export const SEARCH_ID_RE = /^[A-Za-z0-9_.:-]{6,64}$/

/** `gs-<ms>-<8 base36 chars>`, made at the moment of Send. */
export function newSearchId(now: number = Date.now(), rand: () => number = Math.random): string {
  let tail = ''
  while (tail.length < 8) tail += Math.floor(rand() * 36).toString(36)
  return `gs-${now}-${tail.slice(0, 8)}`
}

export interface SearchLock {
  /** Take the lock for this search. False (and nothing changes) when another search holds it. */
  acquire(id: string): boolean
  /** Let go — only if `id` still holds it, so a finished old search can't free a newer one's lock. */
  release(id: string): boolean
  /** True while `id` is the search that holds the lock. */
  isCurrent(id: string): boolean
  held(): string | null
}

export function createSearchLock(): SearchLock {
  let holder: string | null = null
  return {
    acquire(id) {
      if (holder !== null) return false
      holder = id
      return true
    },
    release(id) {
      if (holder !== id) return false
      holder = null
      return true
    },
    isCurrent(id) {
      return holder === id
    },
    held() {
      return holder
    },
  }
}

/**
 * The one gate every Goat Search trigger goes through (send button, Enter,
 * example chips). Returns the new search's id, or null when the text is
 * empty or another search is still running — the caller then does nothing.
 */
export function beginGoatSearch(lock: SearchLock, text: string, makeId: () => string = newSearchId): string | null {
  if (!text || !text.trim()) return null
  if (lock.held() !== null) return null
  const id = makeId()
  return lock.acquire(id) ? id : null
}

/** POST /api/map/chat-filter body. Today's production server ignores the two new fields. */
export function chatFilterBody(message: string, searchId: string, platform: GoatPlatform) {
  return {
    message,
    // Every search is fresh (owner 2026-05-08) — see MapChatPanel.
    current_filters: {},
    search_id: searchId,
    platform,
  }
}

export interface AbortSlot {
  /** Stop whatever this slot is running and hand out a fresh controller. */
  next(): AbortController
  /** Stop the running download, if any. True when something was actually stopped. */
  abort(): boolean
  /** The download that owns `c` finished — forget it (only if it is still the current one). */
  done(c: AbortController): void
  /** True while a download is running in this slot. */
  busy(): boolean
}

export function createAbortSlot(): AbortSlot {
  let current: AbortController | null = null
  return {
    next() {
      if (current && !current.signal.aborted) {
        try { current.abort() } catch {/* already settled */}
      }
      current = new AbortController()
      return current
    },
    abort() {
      const c = current
      current = null
      if (!c || c.signal.aborted) return false
      try { c.abort() } catch {/* already settled */}
      return true
    },
    done(c) {
      if (current === c) current = null
    },
    busy() {
      return !!current && !current.signal.aborted
    },
  }
}

/**
 * Downloads stopped when a new search started. If that new search ends
 * WITHOUT replacing the map (an error, Stop, a name hint, an empty answer),
 * the stopped downloads are run again so the earlier search's map is not
 * left empty.
 */
export interface SearchInterrupt<P> {
  /** The earlier search's map request whose tract download was stopped (null = none was). */
  apply: P | null
  /** A sold-parcel dots download was stopped. */
  dots: boolean
  /** Map generation when it was stopped. Anything that reset the map since moves it on. */
  tractsGen: number
}

export function restoreAfterInterrupt<P>(
  interrupt: SearchInterrupt<P> | null,
  now: { tookOverMap: boolean; tractsGen: number },
): 'tracts' | 'dots' | null {
  if (!interrupt) return null
  // The new search drew its own result — nothing of the old one to bring back.
  if (now.tookOverMap) return null
  // Something else (a filter apply, a reset, another search) already redrew the map.
  if (now.tractsGen !== interrupt.tractsGen) return null
  if (interrupt.apply) return 'tracts' // re-running the tract download also reloads its dots
  if (interrupt.dots) return 'dots'
  return null
}
