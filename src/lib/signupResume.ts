// The sign-up code step must survive the page reloading (12/21). On a phone
// web browser only 73-76% of sign-ups typed the emailed code (the app: 96%):
// the code step lived only in the page's memory, so switching to the mail
// app and back — when the phone reloads the tab, frees its memory, or the
// sign-up ran in another app's built-in browser — showed an empty account
// form again.
//
// What this browser keeps: the email, the first name (for the screen) and
// the resume token send-code gave it. Never the password: the server already
// holds it (hashed) with the pending sign-up. Import-free so node can test it.

export const RESUME_KEY = 'gg_signup_code_step'
/** Forget a sign-up the page has not come back to within a day. */
export const RESUME_MAX_AGE_MS = 24 * 60 * 60 * 1000

export interface SignupResume {
  email: string
  resumeToken: string
  firstName: string
  /** The plan the sign-up page was opened for (?plan=), e.g. 'firm'. */
  plan: string | null
  savedAt: number
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function store(s?: Store | null): Store | null {
  if (s) return s
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null   // private mode / blocked storage: the page simply cannot resume
  }
}

export function saveResume(r: Omit<SignupResume, 'savedAt'>, now = Date.now(), s?: Store | null): void {
  const st = store(s)
  if (!st || !r.email || !r.resumeToken) return
  try {
    st.setItem(RESUME_KEY, JSON.stringify({ ...r, email: r.email.trim().toLowerCase(), savedAt: now }))
  } catch { /* full or blocked storage */ }
}

export function loadResume(now = Date.now(), s?: Store | null): SignupResume | null {
  const st = store(s)
  if (!st) return null
  let raw: string | null = null
  try { raw = st.getItem(RESUME_KEY) } catch { return null }
  if (!raw) return null
  try {
    const r = JSON.parse(raw)
    if (!r || typeof r.email !== 'string' || typeof r.resumeToken !== 'string' || !r.email || !r.resumeToken
        || typeof r.savedAt !== 'number' || now - r.savedAt > RESUME_MAX_AGE_MS || r.savedAt > now + 60_000) {
      clearResume(st)
      return null
    }
    return { email: r.email, resumeToken: r.resumeToken, firstName: typeof r.firstName === 'string' ? r.firstName : '',
      plan: typeof r.plan === 'string' ? r.plan : null, savedAt: r.savedAt }
  } catch {
    clearResume(st)
    return null
  }
}

export function clearResume(s?: Store | null): void {
  const st = store(s)
  try { st?.removeItem(RESUME_KEY) } catch { /* ignore */ }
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
