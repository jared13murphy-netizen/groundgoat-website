// Goat Search recovers on its own (owner 12/28: "I never want to ask someone
// to try ... again"). A search that gets no answer (network drop, our server
// restarting, a 502/503/504 from the load balancer) is sent again by itself,
// a few times, with the SAME search_id. The server (goat_search_dedupe.py,
// _goat_search_once in main.py) answers a repeated search_id with the first
// answer, waits for it if the first is still running, and never logs it
// twice; a failed answer is never replayed. A 4xx is a real answer (403 plan
// gate, 422, 429 too many searches) and is never re-sent. The same rules
// live in the app (src/lib/goatSearchRetry.js).

/** Most sends for one search, the first included. */
export const GOAT_SEARCH_MAX_ATTEMPTS = 3
/** Wait before the 2nd and the 3rd send. */
export const GOAT_SEARCH_RETRY_DELAYS_MS = [700, 2000] as const
/** No new send once this long has passed since the first one began. Keeps
 *  the worst case near 45 s (30 s first send + one 15 s send), as before. */
export const GOAT_SEARCH_RETRY_BUDGET_MS = 35_000
/** First send waits out the server's own ~24 s budget; later sends less. */
export const GOAT_SEARCH_FIRST_TIMEOUT_MS = 30_000
export const GOAT_SEARCH_RETRY_TIMEOUT_MS = 15_000

/** Shown only after every send above got no answer. No "try again", no
 *  blame, nothing that reads as missing data. */
export const GOAT_SEARCH_NO_ANSWER_TEXT = "Goat Search didn't get an answer just now."
/** A 403 from Goat Search with no sentence of its own. */
export const GOAT_SEARCH_NEEDS_PLAN_TEXT = 'Goat Search needs a subscription.'
/** A 429 (the server's 20-a-minute limit answers with no sentence). */
export const GOAT_SEARCH_BUSY_TEXT = 'Too many searches right now. Wait a minute.'

/** What a 4xx from Goat Search shows (phone proof 12/28): the server's own
 *  sentence for 400 / 403 / 429 (it is a real answer, never re-sent), a
 *  plain line when it sent none, and the no-answer line for anything else
 *  or anything that reads like a program error. */
export function goatSearchRefusalText(status: number, detail: unknown): string {
  const d = typeof detail === 'string' ? detail.trim() : ''
  const plain = d.length > 3 && d.length <= 200 && d !== 'Request failed'
    && !/Error|Exception|Traceback|^\d+$|Rate limit exceeded/.test(d)
  if (status === 400 || status === 403 || status === 429) {
    if (plain) return /[.!?]$/.test(d) ? d : `${d}.`
    if (status === 403) return GOAT_SEARCH_NEEDS_PLAN_TEXT
    if (status === 429) return GOAT_SEARCH_BUSY_TEXT
  }
  return GOAT_SEARCH_NO_ANSWER_TEXT
}
/** Shown instead when the browser itself reports no connection. */
export const GOAT_SEARCH_OFFLINE_TEXT = 'This device appears to be offline, so Goat Search could not run.'

export function goatSearchTimeoutMs(attemptNumber: number): number {
  return attemptNumber <= 1 ? GOAT_SEARCH_FIRST_TIMEOUT_MS : GOAT_SEARCH_RETRY_TIMEOUT_MS
}

/** Milliseconds to wait before sending again, or null = stop and report. */
export function goatSearchRetryDelay(a: {
  attemptsDone: number
  elapsedMs: number
  status?: number
  stopped?: boolean
  offline?: boolean
}): number | null {
  if (a.stopped || a.offline) return null
  if (typeof a.status === 'number' && a.status < 500) return null
  if (a.attemptsDone >= GOAT_SEARCH_MAX_ATTEMPTS) return null
  if (a.elapsedMs >= GOAT_SEARCH_RETRY_BUDGET_MS) return null
  const i = Math.max(0, a.attemptsDone - 1)
  return GOAT_SEARCH_RETRY_DELAYS_MS[Math.min(i, GOAT_SEARCH_RETRY_DELAYS_MS.length - 1)]
}

/** One AbortController per send (a controller a timeout aborted stays
 *  aborted, so a re-send on it would fail at once). `onCurrent` hears each
 *  new one, so Stop always aborts the send in flight. */
export function createSendAborts(onCurrent?: (c: AbortController) => void) {
  let current = new AbortController()
  onCurrent?.(current)
  return {
    forSend(attemptNumber: number): AbortController {
      if (attemptNumber > 1) {
        current = new AbortController()
        onCurrent?.(current)
      }
      return current
    },
    current: () => current,
  }
}

export type GoatSearchOutcome<T> =
  | { kind: 'answer'; value: T; attempts: number }
  | { kind: 'stopped'; attempts: number }
  | { kind: 'failed'; error: unknown; attempts: number; offline: boolean }

/** Sends one search until it gets an answer, Stop is pressed, or the rules
 *  above say stop. `send` resolves with an answer or throws; a thrown error
 *  may carry `httpStatus` (a 5xx is re-sent, a 4xx never reaches here as a
 *  throw on the website). */
export async function runGoatSearchWithRetry<T>(o: {
  send: (attemptNumber: number, timeoutMs: number) => Promise<T>
  stopped: () => boolean
  offline?: () => boolean
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}): Promise<GoatSearchOutcome<T>> {
  const now = o.now || Date.now
  const sleep = o.sleep || ((ms: number) => new Promise<void>(r => setTimeout(r, ms)))
  const offline = () => { try { return !!o.offline?.() } catch { return false } }
  const startedAt = now()
  for (let n = 1; ; n++) {
    try {
      const value = await o.send(n, goatSearchTimeoutMs(n))
      if (o.stopped()) return { kind: 'stopped', attempts: n }
      return { kind: 'answer', value, attempts: n }
    } catch (error) {
      if (o.stopped()) return { kind: 'stopped', attempts: n }
      const status = typeof (error as any)?.httpStatus === 'number' ? (error as any).httpStatus : undefined
      const off = offline()
      const delay = goatSearchRetryDelay({ attemptsDone: n, elapsedMs: now() - startedAt, status, offline: off })
      if (delay === null) return { kind: 'failed', error, attempts: n, offline: off }
      await sleep(delay)
      if (o.stopped()) return { kind: 'stopped', attempts: n }
    }
  }
}

/** Shown when the map's own load of a search's results got no answer
 *  (fetchWithAuth already re-asks a GET on its own). */
export const GOAT_SEARCH_MAP_LOAD_TEXT = "The map didn't load these results just now."
