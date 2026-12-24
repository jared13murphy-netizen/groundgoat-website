// What the page ended up SHOWING (owner 12/23).
//
// A customer on a locked-down work computer signed in and landed on a page
// telling him to subscribe. Our server log only has the requests that reached
// us; it cannot say what his screen did with the answers ("your logs are
// inaccurate for website clicks"). So the pages that decide where a signed-in
// person lands (/signin, /access, /account, /reset-password) each tell our
// server, once, what the person is now looking at and why the page chose it.
//
// OBSERVATION ONLY. Nothing here decides anything: a page calls report()
// next to the line that already did the deciding. A report that cannot be
// sent changes nothing, is never sent again, and shows nothing.
//
// What one report holds (one short line, the sign-up log's `detail`):
//   <page> <outcome>; <why>; asked again N times[, last answer S]; N ms; page signed in: yes|no
//   - outcome: one of PAGE_OUTCOMES[page] below, the only list there is
//   - why: the answer the page acted on (the "who am I" status, what it
//     read about the plan). Never a password, a token, or a typed email.
//   - asked again N times: how often "who am I" / "what plan" got no real
//     answer since the page opened and was asked again (lib/apiRoute does
//     that by itself until our server answers); last answer = the last such
//     non-answer (none = nothing came back, or a status like 503)
//   - N ms: since the page opened (or since the button was pressed)
// Who it is: our server reads that from the sign-in token the request
// carries, as on every request; a signed-out visitor is known by address.
//
// It goes by the website's own address like every other request
// (lib/apiRoute wraps fetch; www.../api/relay/signup-events/anon), with
// keepalive so it still leaves when the page is moving on.
//
// Import-free, so node runs its tests directly (pageOutcome.test.mts).

/** Every outcome a page can report. The ONE list. Words: a-z and _, 20 at most
 *  (our server files the word as the row's status). */
export const PAGE_OUTCOMES = {
  signin: [
    'to_access',          // signed in, sent to the map
    'to_account',         // signed in, sent to the account page
    'to_plan_step',       // signed in, no plan: sent to choose a plan
    'to_other_page',      // signed in, sent to the page asked for (?redirect=)
    'signin_failed',      // a message is shown (wrong password, no answer, ...)
    'account_not_loaded', // signed in, account not read: "Try again" is shown
    'still_waiting',
  ],
  access: [
    'map_shown',
    'to_home',            // sent to the home page
    'to_account',         // Basic: sent to the account page
    'to_signin',          // a link to one listing, no sign-in: sent to sign in
    'blank_page',         // the page stayed and shows nothing
    'still_waiting',
  ],
  account: [
    'map_button',         // the account page with "Open the Map"
    'no_map_button',      // the account page, a plan, no map button
    'no_plan_card',       // "No active subscription / Choose a Plan"
    'payment_due_card',   // "Your subscription needs renewing"
    'plan_unknown',       // the account page, plan not read: neither card
    'app_return',         // the "return to the app" screen after a checkout
    'to_signin',          // sent to sign in
    'still_waiting',
  ],
  reset_password: [
    'to_access',          // new password saved, signed in, sent to the map
    'saved_sign_in_next', // "Password Reset!" with a Sign In button
    'reset_failed',       // a message is shown
    'still_waiting',
  ],
} as const

export type OutcomePage = keyof typeof PAGE_OUTCOMES
export const STILL_WAITING = 'still_waiting'
/** A page that has not settled after this long says so, once. */
export const WAITING_AFTER_MS = 10000
/** No page load ever sends more than this many reports. */
export const MAX_REPORTS = 8
const DETAIL_MAX = 260
const REASON_MAX = 150

export function isOutcome(page: string, outcome: string): boolean {
  const list: readonly string[] | undefined = (PAGE_OUTCOMES as Record<string, readonly string[]>)[page]
  return Array.isArray(list) && list.includes(outcome)
}

/** A reason, safe to keep: one line, nothing after a "?" in a path, no email
 *  address, no long run of letters and digits (a token), short. */
export function cleanReason(reason: unknown): string {
  if (reason === null || reason === undefined) return ''
  let r = String(reason).replace(/[\u0000-\u001f\u007f]+/g, ' ')
  r = r.replace(/\?\S*/g, '')
  r = r.replace(/\S+@\S+/g, '[email]')
  r = r.replace(/[A-Za-z0-9_\-.]{24,}/g, '[removed]')
  return r.replace(/;/g, ',').replace(/\s+/g, ' ').trim().slice(0, REASON_MAX)
}

/** "who am I: 200, account: individual, map: yes, app only: no (web map true,
 *  nationwide false, states 2)": the answer a page acted on. `flags` are the
 *  page's own decisions (lib/accessGate), handed in, never worked out here. */
export function whoReason(status: number | null | undefined, me?: any,
                          flags?: { map?: boolean; appOnly?: boolean }): string {
  const s = `who am I: ${status === null || status === undefined ? 'no answer' : status}`
  if (!me || typeof me !== 'object') return s
  const yn = (v: unknown) => (v === true ? 'yes' : v === false ? 'no' : 'not set')
  const states = Array.isArray(me.allowed_states) ? String(me.allowed_states.length) : 'none'
  const parts = [s, `account: ${String(me.account_type ?? 'not set').slice(0, 20)}`]
  if (flags && flags.map !== undefined) parts.push(`map: ${yn(flags.map)}`)
  if (flags && flags.appOnly !== undefined) parts.push(`app only: ${yn(flags.appOnly)}`)
  return `${parts.join(', ')} (web map ${yn(me.can_use_web_map)}, nationwide ${yn(me.nationwide_plan)}, states ${states})`
}

/** Where sign-in sent the person, as an outcome word (the path decides). */
export function signinOutcome(go: string, toPlanStep?: boolean): string {
  if (toPlanStep) return 'to_plan_step'
  if (/^\/access(\/|\?|$)/.test(go)) return 'to_access'
  if (/^\/account(\?|$)/.test(go)) return 'to_account'
  return 'to_other_page'
}

export interface AskCount { n: number; last: number | null }

/** The one line our server keeps. */
export function outcomeDetail(page: string, outcome: string, reason: unknown,
                              asks: AskCount, ms: number, signedIn: boolean): string {
  const why = cleanReason(reason)
  const n = Math.max(0, Math.floor(Number(asks?.n) || 0))
  const last = n > 0 ? `, last answer ${asks.last === null || asks.last === undefined ? 'none' : asks.last}` : ''
  // num-ok: milliseconds since the page opened and a count of asks, not land numbers
  const tail = `asked again ${n} times${last}; ${Math.max(0, Math.round(Number(ms) || 0))} ms; page signed in: ${signedIn ? 'yes' : 'no'}`
  return `${page} ${outcome}; ${why ? `${why}; ` : ''}${tail}`.slice(0, DETAIL_MAX)
}

export interface OutcomeRequest {
  url: string
  init: { method: 'POST'; headers: Record<string, string>; body: string; keepalive: true }
}

/** The request for one report, or null when the page / outcome is not on the list. */
export function outcomeRequest(apiUrl: string, page: string, outcome: string, detail: string,
                               token: string | null | undefined): OutcomeRequest | null {
  if (!isOutcome(page, outcome)) return null
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  // The sign-in token goes where it goes on every request (the header), so
  // our server knows who this is. Never in the body.
  if (token) headers.Authorization = `Bearer ${token}`
  return {
    url: `${String(apiUrl).replace(/\/+$/, '')}/api/signup-events/anon`,
    init: { method: 'POST', headers, body: JSON.stringify({ event: 'page_outcome', platform: 'web', detail }), keepalive: true },
  }
}

export interface ReporterDeps {
  /** Send it and forget it. */
  post: (url: string, init: OutcomeRequest['init']) => void
  now: () => number
  /** "who am I" / "what plan" asks that got no real answer so far, and the
   *  last such non-answer (lib/apiRouteInstall counts them). */
  asks: () => AskCount
  token: () => string | null
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (t: unknown) => void
}

export interface PageReporter {
  /** The page (or a press of its button) starts working towards an outcome. */
  begin: () => void
  /** The page settled. `left` = it is sending the person to another page:
   *  nothing after that is reported from this page load. */
  report: (outcome: string, reason?: unknown, opts?: { left?: boolean }) => void
  /** The page is closing: no "still waiting" after this. */
  stop: () => void
}

function browserDeps(): ReporterDeps {
  const w: any = typeof window !== 'undefined' ? window : null
  return {
    // window.fetch is lib/apiRoute's wrapper: the website's own address.
    post: (url, init) => { if (w && typeof w.fetch === 'function') w.fetch(url, init).catch(() => {}) },
    now: () => Date.now(),
    asks: () => {
      const a = w?.__ggAccountAsks
      return a && typeof a.n === 'number' ? { n: a.n, last: a.last ?? null } : { n: 0, last: null }
    },
    token: () => { try { return w ? w.localStorage.getItem('auth_token') : null } catch { return null } },
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (t) => clearTimeout(t as any),
  }
}

/** One page load's reporter. Never throws, whatever happens inside. */
export function createPageReporter(page: OutcomePage, apiUrl: string, deps?: Partial<ReporterDeps>): PageReporter {
  let d: ReporterDeps | null = null
  const D = (): ReporterDeps => (d ||= { ...browserDeps(), ...(deps || {}) })
  const sent = new Set<string>()
  let count = 0
  let startedAt: number | null = null
  let asksAtStart = 0
  let settled = false
  let left = false
  let timer: unknown = null

  const safe = (fn: () => void) => { try { fn() } catch { /* a report never breaks a page */ } }
  const clear = () => { if (timer !== null) { D().clearTimer(timer); timer = null } }

  function emit(outcome: string, reason: unknown) {
    if (!isOutcome(page, outcome)) return
    const why = cleanReason(reason)
    const key = `${outcome}|${why}`
    if (sent.has(key) || count >= MAX_REPORTS) return
    sent.add(key)
    count++
    const now = D().now()
    if (startedAt === null) startedAt = now
    const a = D().asks()
    const token = D().token()
    const detail = outcomeDetail(page, outcome, why, { n: Math.max(0, a.n - asksAtStart), last: a.last },
      now - startedAt, !!token)
    const req = outcomeRequest(apiUrl, page, outcome, detail, token)
    if (req) D().post(req.url, req.init)
  }

  return {
    begin: () => safe(() => {
      if (left) return
      clear()
      startedAt = D().now()
      asksAtStart = D().asks().n
      settled = false
      timer = D().setTimer(() => safe(() => {
        timer = null
        if (!settled && !left) emit(STILL_WAITING, 'no outcome yet')
      }), WAITING_AFTER_MS)
    }),
    report: (outcome, reason, opts) => safe(() => {
      if (left) return
      settled = true
      clear()
      if (opts?.left) left = true
      emit(outcome, reason)
    }),
    stop: () => safe(() => { settled = true; clear() }),
  }
}
