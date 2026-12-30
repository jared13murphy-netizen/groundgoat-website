// Things finish on their own (owner 12/28: "I never want to ask someone to
// try ... again"). The sign-up, sign-in, notification and plan pages use
// these three rules instead of a "Try again" button:
//
//   keepTrying  a request that is safe to repeat (a read, or a save that
//               sends the whole new state) is sent again by itself, 2 s, 4 s,
//               8 s, then every 15 s, and at once when the connection
//               returns. Only a real answer ends it.
//   sendOnce    a request that must never go twice (a charge, a checkout) is
//               held until the device is online, then sent once. It is never
//               repeated here.
//   sendCheckout  opening a payment page: sent again by itself, every time
//               with the same Idempotency-Key, so our server and Stripe make
//               ONE checkout for one press (server: request_repeat.py).
//   noAnswer    true when a sent request got no answer, so the page can look
//               up what happened instead of guessing.
//
// Import-free, so node runs its tests directly.

export const STILL_CONNECTING = "We're still connecting. This will finish on its own."
export const STILL_SAVING = "We're still saving this. It will finish on its own."
/** A charge or plan change whose answer was lost: the page has just read the
 *  plan / team again and shows it, whichever way it went. */
export const LOST_ANSWER_PLAN = 'The connection dropped before the answer came back. This page shows your plan as it is now.'
export const LOST_ANSWER_TEAM = 'The connection dropped before the answer came back. This page shows your team as it is now.'
export const WAITING_FOR_CONNECTION = "You're offline. This will continue on its own once you're connected."

/** No answer worth showing: busy, restarting or broken for a moment. */
export function isTransientStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500
}

/** Thrown by `run` (through askAgainIfBusy) to be asked again. */
export class AskAgain extends Error {
  constructor(why = 'ask again') { super(why); this.name = 'AskAgain' }
}

/** The page went away, or the person moved on. Nothing to show. */
export class StoppedTrying extends Error {
  constructor() { super('stopped'); this.name = 'StoppedTrying' }
}
export function isStopped(e: unknown): boolean {
  return (e as any)?.name === 'StoppedTrying'
}

/** The response when it is a real answer; otherwise it is asked again. */
export function askAgainIfBusy<R extends { status: number }>(res: R): R {
  if (isTransientStatus(res.status)) throw new AskAgain(`HTTP ${res.status}`)
  return res
}

/** Asked again only when the load balancer answered for us (502 / 503 / 504):
 *  our own 429 and 500 are shown as they are. */
export function askAgainIfGateway<R extends { status: number }>(res: R): R {
  if (res.status === 502 || res.status === 503 || res.status === 504) throw new AskAgain(`HTTP ${res.status}`)
  return res
}

/** The status with the body read; a body cut off on the way is asked again. */
export async function readOrAskAgain(res: Response): Promise<{ ok: boolean; status: number; body: any }> {
  askAgainIfBusy(res)
  try {
    return { ok: res.ok, status: res.status, body: await res.json() }
  } catch {
    if (res.ok) throw new AskAgain('the answer was cut off')
    return { ok: false, status: res.status, body: null }
  }
}

/** The request got no answer at all: dropped, blocked or timed out. */
export function noAnswer(e: unknown): boolean {
  const n = (e as any)?.name
  if (n === 'AbortError' || n === 'TimeoutError') return true
  return n === 'TypeError' && /failed to fetch|load failed|networkerror|network request failed|network connection|fetch failed|terminated/i.test(String((e as any)?.message))
}

/** 2 s, 4 s, 8 s, then every 15 s (the same steps as whoAmIWaitMs). */
export function keepWaitMs(attempt: number): number {
  return Math.min(15000, 2000 * Math.pow(2, Math.max(0, Math.min(attempt, 10))))
}

export interface TryDeps {
  online: () => boolean
  /** Resolves after ms, or as soon as the device comes back online. */
  wait: (ms: number) => Promise<void>
}

export interface KeepOpts {
  /** false = the page is gone or the person cancelled: stop. */
  alive?: () => boolean
  /** Told before each wait (1 = after the first failed try). */
  onWaiting?: (tries: number, offline: boolean) => void
  /** Most sends in all; none = until a real answer. */
  maxTries?: number
  deps?: Partial<TryDeps>
}

function defaultDeps(): TryDeps {
  const w: any = typeof window !== 'undefined' ? window : null
  return {
    online: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
    wait: (ms) => new Promise<void>((resolve) => {
      const done = () => { clearTimeout(t); w?.removeEventListener('online', done); resolve() }
      const t = setTimeout(done, ms)
      w?.addEventListener('online', done)
    }),
  }
}

/** Only for requests that are safe to repeat. Throws the run's own error for
 *  a real refusal, StoppedTrying when no longer wanted, and the last failure
 *  after `maxTries`. */
export async function keepTrying<T>(run: (tries: number) => Promise<T>, o: KeepOpts = {}): Promise<T> {
  const d = { ...defaultDeps(), ...o.deps }
  for (let tries = 0; ; tries++) {
    if (o.alive && !o.alive()) throw new StoppedTrying()
    try {
      const out = await run(tries)
      if (o.alive && !o.alive()) throw new StoppedTrying()
      return out
    } catch (e) {
      if (o.alive && !o.alive()) throw new StoppedTrying()
      if ((e as any)?.name !== 'AskAgain' && !noAnswer(e)) throw e
      if (o.maxTries && tries + 1 >= o.maxTries) throw e
      o.onWaiting?.(tries + 1, !d.online())
      await d.wait(keepWaitMs(tries))
    }
  }
}

/** For a request that must never go twice: wait for the connection, then
 *  send it once. No answer is the caller's to look up, never to repeat. */
export async function sendOnce<T>(run: () => Promise<T>, o: Omit<KeepOpts, 'maxTries'> = {}): Promise<T> {
  const d = { ...defaultDeps(), ...o.deps }
  for (let n = 1; !d.online(); n++) {
    if (o.alive && !o.alive()) throw new StoppedTrying()
    o.onWaiting?.(n, true)
    await d.wait(15000)
  }
  if (o.alive && !o.alive()) throw new StoppedTrying()
  return run()
}

/** A random id nobody else can guess. */
export function newRequestId(): string {
  const c: any = (globalThis as any).crypto
  if (c?.randomUUID) return c.randomUUID()
  return Array.from(c.getRandomValues(new Uint8Array(16)) as Uint8Array, (b) => b.toString(16).padStart(2, '0')).join('')
}

let pageId: string | null = null
/** For a one-time link: the same id on every ask of this page load, repeats
 *  marked, so a repeat gets the same success instead of "already used". */
export function linkHeaders(tries: number): Record<string, string> {
  pageId = pageId || newRequestId()
  return { 'X-GG-Request': pageId, ...(tries > 0 ? { 'X-GG-Repeat': '1' } : {}) }
}

let presses = 0
/** For one press of a sign-in step: "<page id>.<press number>", made once and
 *  sent with the first send and every repeat, so our server sees one press
 *  whichever copy arrives first, and an older press never undoes a newer one. */
export function newPressKey(): string {
  pageId = pageId || newRequestId()
  presses += 1
  return `${pageId}.${presses}`
}

/** The payment page is still being made (425), or the load balancer answered
 *  for our server. A 503 our server wrote itself says why: shown, not repeated. */
async function checkoutStillOpening(res: Response): Promise<boolean> {
  if (res.status === 425 || res.status === 502 || res.status === 504) return true
  if (res.status !== 503) return false
  const body = await res.clone().json().catch(() => null)
  return typeof body?.detail !== 'string'
}

export const CHECKOUT_TRIES = 4

/** Open a payment page. `run` must send the headers it is given: one press is
 *  one key, on every repeat, so there is never a second checkout. A new press
 *  is a new key. Bounded; the last answer or failure is the caller's. */
export async function sendCheckout(run: (headers: Record<string, string>) => Promise<Response>,
  o: Omit<KeepOpts, 'maxTries'> = {}): Promise<Response> {
  const headers = { 'Idempotency-Key': newRequestId() }
  return sendOnce(() => keepTrying(async (tries) => {
    const res = await run(headers)
    if (tries + 1 < CHECKOUT_TRIES && await checkoutStillOpening(res)) throw new AskAgain(`HTTP ${res.status}`)
    return res
  }, { ...o, maxTries: CHECKOUT_TRIES }), o)
}
