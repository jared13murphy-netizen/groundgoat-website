// The sign-up code step must survive the page reloading (12/21). On a phone
// web browser only 73-76% of sign-ups typed the emailed code (the app: 96%):
// the code step lived only in the page's memory, so switching to the mail
// app and back — when the phone reloads the tab, frees its memory, or the
// sign-up ran in another app's built-in browser — showed an empty account
// form again.
//
// Two tabs never cross (12/28): each tab keeps its own copy and a reload reads
// only that. The browser-wide copy is for a tab opened later (the first one
// was closed), which takes it once.
//
// What this browser keeps: the email, the first name (for the screen), the
// plan and the resume token send-code gave it. Once the code is verified
// (12/28), this TAB also keeps what the plan step needs to come back after a
// reload (sessionStorage: gone when the tab is closed), for the hour the
// server honours it. Never the password: the server already holds it (hashed)
// with the pending sign-up. Import-free so node can test it.

export const RESUME_KEY = 'gg_signup_code_step'
/** Forget a sign-up the page has not come back to within a day. */
export const RESUME_MAX_AGE_MS = 24 * 60 * 60 * 1000

/** This tab only: the verified half of the sign-up (the plan step). */
export const VERIFIED_KEY = 'gg_signup_plan_step'
/** The server honours a verified code for an hour. */
export const VERIFIED_MAX_AGE_MS = 60 * 60 * 1000

/** The code of the referral link this browser came in by. */
export const REFERRAL_KEY = 'groundgoat_referral_code'

export type Cycle = 'monthly' | 'annual'

export interface VerifiedSignup {
  /** verify-code's verification token. */
  token: string
  lastName: string
  phone: string
  homeState: string
  homeCounty: string
  /** verify-code's trial_eligible; null = it did not say. */
  trialEligible: boolean | null
}

export interface SignupResume {
  email: string
  resumeToken: string
  firstName: string
  /** The plan and cycle chosen so far (?plan= / ?cycle=, or on the page). */
  plan: string | null
  cycle?: Cycle | null
  /** Absent / null: at the code box. */
  verified?: VerifiedSignup | null
  /** When the code was first sent; saving again never renews it. */
  savedAt: number
  /** When the last code email went out: Resend opens 60 s after it. */
  sentAt?: number
}

/** The same wait as the app (utils/pendingSignup.js). */
export const RESEND_WAIT_S = 60

/** The time of the last send, from our server's `resend_in` (seconds left);
 *  a server that does not say = it was sent just now. */
export function sentAtFrom(resendIn: unknown, now = Date.now()): number {
  if (typeof resendIn !== 'number' || !Number.isFinite(resendIn)) return now
  return now - (RESEND_WAIT_S - Math.min(RESEND_WAIT_S, Math.max(0, resendIn))) * 1000
}

/** Whole seconds until Resend opens; 0 when nothing was sent. */
export function resendWaitSeconds(sentAt: number | null | undefined, now = Date.now()): number {
  if (!sentAt) return 0
  return Math.min(RESEND_WAIT_S, Math.max(0, Math.ceil(RESEND_WAIT_S - (now - sentAt) / 1000)))
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function store(s: Store | null | undefined, kind: 'localStorage' | 'sessionStorage'): Store | null {
  if (s) return s
  try {
    return typeof window !== 'undefined' ? window[kind] : null
  } catch {
    return null   // private mode / blocked storage: the page simply cannot resume
  }
}

function readJson(st: Store | null, key: string): any {
  try { return JSON.parse(st?.getItem(key) || 'null') } catch { return null }
}

export function saveResume(r: Omit<SignupResume, 'savedAt'>, now = Date.now(), s?: Store | null, tab?: Store | null): void {
  const st = store(s, 'localStorage')
  const ts = store(tab, 'sessionStorage')
  if (!st || !r.email || !r.resumeToken) return
  const { verified, ...rest } = r
  const email = r.email.trim().toLowerCase()
  const old = [readJson(ts, RESUME_KEY), readJson(st, RESUME_KEY)].find(o => o?.resumeToken === r.resumeToken)
  const savedAt = typeof old?.savedAt === 'number' ? old.savedAt : now
  const sentAt = r.sentAt ?? old?.sentAt
  for (const to of [st, ts]) {
    try { to?.setItem(RESUME_KEY, JSON.stringify({ ...rest, email, savedAt, sentAt })) } catch { /* full or blocked storage */ }
  }
  try {
    if (!verified) { ts?.removeItem(VERIFIED_KEY); return }
    const was = readJson(ts, VERIFIED_KEY)
    const verifiedAt = was?.token === verified.token && typeof was.verifiedAt === 'number' ? was.verifiedAt : now
    ts?.setItem(VERIFIED_KEY, JSON.stringify({ ...verified, resumeToken: r.resumeToken, verifiedAt }))
  } catch { /* full or blocked storage */ }
}

/** This tab's verified half: only for the same sign-up, only within the hour. */
function loadVerified(resumeToken: string, now: number, ts: Store | null): VerifiedSignup | null {
  const v = readJson(ts, VERIFIED_KEY)
  if (!v) return null
  if (typeof v.token !== 'string' || !v.token || v.resumeToken !== resumeToken || typeof v.verifiedAt !== 'number'
      || now - v.verifiedAt >= VERIFIED_MAX_AGE_MS || v.verifiedAt > now + 60_000) {
    try { ts?.removeItem(VERIFIED_KEY) } catch { /* ignore */ }
    return null
  }
  const str = (x: unknown) => (typeof x === 'string' ? x : '')
  return { token: v.token, lastName: str(v.lastName), phone: str(v.phone), homeState: str(v.homeState),
    homeCounty: str(v.homeCounty), trialEligible: typeof v.trialEligible === 'boolean' ? v.trialEligible : null }
}

export function loadResume(now = Date.now(), s?: Store | null, tab?: Store | null): SignupResume | null {
  const st = store(s, 'localStorage')
  const ts = store(tab, 'sessionStorage')
  let own: string | null = null
  try { own = ts?.getItem(RESUME_KEY) ?? null } catch { /* blocked */ }
  // A new tab takes the browser's sign-up, once; from then on (even with
  // nothing to take: 'null') this tab reads only its own.
  const r = readJson(own === null ? st : ts, RESUME_KEY)
  if (own === null) {
    try { ts?.setItem(RESUME_KEY, JSON.stringify(r)) } catch { /* full or blocked storage */ }
  }
  if (!r || typeof r.email !== 'string' || typeof r.resumeToken !== 'string' || !r.email || !r.resumeToken
      || typeof r.savedAt !== 'number' || now - r.savedAt > RESUME_MAX_AGE_MS || r.savedAt > now + 60_000) {
    if (r) clearResume(st, ts)
    return null
  }
  return { email: r.email, resumeToken: r.resumeToken, firstName: typeof r.firstName === 'string' ? r.firstName : '',
    plan: typeof r.plan === 'string' ? r.plan : null, cycle: urlCycle(r.cycle),
    verified: loadVerified(r.resumeToken, now, ts), savedAt: r.savedAt,
    ...(typeof r.sentAt === 'number' ? { sentAt: r.sentAt } : {}) }
}

export function clearResume(s?: Store | null, tab?: Store | null): void {
  try { store(s, 'localStorage')?.removeItem(RESUME_KEY) } catch { /* ignore */ }
  const ts = store(tab, 'sessionStorage')
  try { ts?.removeItem(VERIFIED_KEY); ts?.removeItem(RESUME_KEY) } catch { /* ignore */ }
  // 'null', not gone: a reload of this tab must not take up another tab's.
  try { ts?.setItem(RESUME_KEY, 'null') } catch { /* ignore */ }
}

/** ?cycle= as a cycle; null = the address does not name one. */
export function urlCycle(v: unknown): Cycle | null {
  return v === 'monthly' || v === 'annual' ? v : null
}

/** The address with the plan / cycle now chosen, where it names one (the
 *  address wins on a reload, so it has to follow a change made on the page).
 *  null = nothing to change. */
export function followChoice(href: string, plan: string, cycle: Cycle): string | null {
  const u = new URL(href)
  if (u.searchParams.has('plan')) u.searchParams.set('plan', plan)
  if (u.searchParams.has('cycle')) u.searchParams.set('cycle', cycle)
  return u.search === new URL(href).search ? null : u.toString()
}

/** A page back from a reload sends no password: the server uses the verified
 *  sign-up's saved one. When it asks for the password instead, that
 *  verification has run out (1 hour) and the email needs a fresh code. */
export function verificationLapsed(status: number, body: unknown, hasPassword: boolean): boolean {
  if (hasPassword || (status !== 400 && status !== 422)) return false
  return /password/i.test(JSON.stringify((body as any)?.detail ?? ''))
}

/** Short label of another app's built-in browser, from the User-Agent; null
 *  in a normal browser. Never the raw User-Agent (the log keeps a label). */
export function inAppBrowser(ua: string | null | undefined): string | null {
  const u = (ua || '').toLowerCase()
  if (!u) return null
  if (u.includes('fban') || u.includes('fbav') || u.includes('fb_iab') || u.includes('fbios')) {
    return u.includes('messenger') || u.includes('orca') ? 'messenger' : 'facebook'
  }
  if (u.includes('instagram')) return 'instagram'
  if (u.includes('musical_ly') || u.includes('bytedancewebview') || u.includes('tiktok')) return 'tiktok'
  if (u.includes('linkedinapp')) return 'linkedin'
  if (u.includes('snapchat')) return 'snapchat'
  if (u.includes('twitter') || u.includes('twitterandroid')) return 'x'
  if (u.includes('pinterest')) return 'pinterest'
  if (u.includes(' gsa/')) return 'google_app'
  if (u.includes('gmail')) return 'gmail'
  if (u.includes('yahoo') && u.includes('mobile') && u.includes('ymobile')) return 'yahoo_mail'
  // Android WebView marks itself "; wv)"; an iPhone app's web view has no
  // "Safari/" in its User-Agent (Safari, Chrome and Firefox on iOS do).
  if (u.includes('android') && u.includes('; wv)')) return 'webview'
  if ((u.includes('iphone') || u.includes('ipad')) && u.includes('applewebkit') && !u.includes('safari/')) return 'webview'
  return null
}

/** android | iphone | ipad | computer */
export function deviceKind(ua: string | null | undefined): string {
  const u = (ua || '').toLowerCase()
  if (u.includes('android')) return 'android'
  if (u.includes('iphone') || u.includes('ipod')) return 'iphone'
  if (u.includes('ipad')) return 'ipad'
  return 'computer'
}

/** The funnel row's detail: "android in-app facebook", "iphone", "computer". */
export function codeScreenDetail(ua: string | null | undefined, extra?: string): string {
  const app = inAppBrowser(ua)
  return [deviceKind(ua), app ? `in-app ${app}` : '', extra || ''].filter(Boolean).join(' ')
}

/** Only the 6 digits, whatever was typed, pasted or autofilled. */
export function cleanCode(v: string): string {
  return (v || '').replace(/\D/g, '').slice(0, 6)
}

/** How often the code screen asks whether the email's link was tapped. */
export const STATUS_POLL_MS = 4000
