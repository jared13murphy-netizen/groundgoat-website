/**
 * Ground Goat staff are not ad conversions or audiences (owner 2026-11-20:
 * "filter ground goat admins and ground goat sales users out").
 *
 * A browser is "internal" once anyone on it has signed in as an admin or a
 * sales user (or with an @groundgoat.com email). The mark is remembered in
 * localStorage so it still holds after they sign out and browse the public
 * site. Staff pages (/admin) are always internal.
 *
 * A browser sending Global Privacy Control (navigator.globalPrivacyControl)
 * is treated the same way: no ad tags at all. The Privacy Policy promises
 * this as the California "opt out of sharing" signal (owner 2026-11-20).
 *
 * The same rule runs as plain JS in the <head> before Google Tag Manager
 * loads (INTERNAL_CHECK_JS, used by GoogleTagManager.tsx) — keep both in step.
 *
 * Pages whose address carries a secret (a sign-in, password or unsubscribe
 * link) load no ad tag either (owner 2026-12-29): SECRET_PAGES below, and any
 * address with ?token= / code= / email=. And the tags run only on AD_PAGES.
 * adTagsOff() is the whole rule; every ad tag asks it, and adGuard.ts asks it
 * again at each request they make.
 * The backend applies the same exclusion to server-side conversions
 * (ad_conversions.py).
 */

export const STAFF_ACCOUNT_TYPES = ['groundgoat_admin', 'groundgoat_sales', 'groundgoat_sales_manager']
const MARK = 'gg_internal'

/** Global Privacy Control: the visitor opted out of sale/sharing. */
export function hasGlobalPrivacyControl(): boolean {
  try {
    return typeof navigator !== 'undefined' && (navigator as any).globalPrivacyControl === true
  } catch {
    return false
  }
}

/** True when no ad tag may run for this browser: staff, or GPC. */
export function isInternalVisitor(): boolean {
  if (typeof window === 'undefined') return false
  if (hasGlobalPrivacyControl()) return true
  try {
    if (window.location.pathname.startsWith('/admin')) return true
    if (localStorage.getItem(MARK) === '1') return true
    const u = JSON.parse(localStorage.getItem('user') || 'null')
    if (u && (STAFF_ACCOUNT_TYPES.includes(u.account_type) || /@groundgoat\.com$/i.test(u.email || ''))) {
      localStorage.setItem(MARK, '1')
      return true
    }
  } catch {
    // Storage blocked: treat as a visitor.
  }
  return false
}

/** The same check for the inline <head> script (runs before any bundle). */
export const INTERNAL_CHECK_JS =
  `var gi=false;try{if(navigator.globalPrivacyControl===true||location.pathname.indexOf('/admin')===0)gi=true;` +
  `else if(localStorage.getItem('${MARK}')==='1')gi=true;` +
  `else{var gu=JSON.parse(localStorage.getItem('user')||'null');` +
  `if(gu&&(${JSON.stringify(STAFF_ACCOUNT_TYPES)}.indexOf(gu.account_type)>=0||/@groundgoat\\.com$/i.test(gu.email||''))){` +
  `localStorage.setItem('${MARK}','1');gi=true;}}}catch(e){}`

// ── Pages with a secret in the address ──────────────────────────────────────
// next.config.js gives the same pages a stricter Referrer-Policy;
// adPrivacy.test.mts keeps the two lists equal and complete.
export const SECRET_PAGES = [
  '/auth/magic-link', '/reset-password', '/verify', '/unsubscribe', '/updates/confirm', '/updates/unsubscribe',
  '/feedback/cancel', '/3d-terrain',
]
const SECRET_QUERY = '[?&](token|code|email)='

export function isSecretPage(): boolean {
  if (typeof window === 'undefined') return false
  return SECRET_PAGES.includes(window.location.pathname.replace(/\/$/, '')) || new RegExp(SECRET_QUERY).test(window.location.search)
}

// ── The only pages with ad tags ─────────────────────────────────────────────
// Google's, Meta's and TikTok's scripts can read what is on the page and typed
// into it. Landowner, parcel and mailing data never goes to an outside service
// (owner 2026-12-29), so all three run ONLY on these pages: public marketing,
// sign-in, sign-up. Any other page, new ones included, has none.
export const AD_PAGES = [
  '/', '/basic', '/premium', '/management-firm', '/image-gallery', '/expo-awards', '/terms', '/privacy', '/signin', '/signup',
]
// One more for Google and Meta: the page Stripe sends a buyer back to, where a
// trial or purchase is counted. It shows the buyer's own account and nothing
// about land. TikTok counts no trial or purchase, so it stays off there.
const CHECKOUT_RETURN = '[?&]subscription=success(&|$)'
const CHECKOUT_ID = '[?&]session_id=cs_'

const onListedPage = () => AD_PAGES.includes(window.location.pathname.replace(/\/$/, '') || '/')

export function isAdPage(): boolean {
  const { pathname, search } = window.location
  return onListedPage() ||
    (pathname.replace(/\/$/, '') === '/account' && new RegExp(CHECKOUT_RETURN).test(search) && new RegExp(CHECKOUT_ID).test(search))
}

/** No ad tag may load or report now: staff, GPC, a page not listed above, a
 *  secret in the address, or a tab where the scripts were already running when
 *  it moved on to another page (ggAdStop, set by adPageReady in adEvents.ts):
 *  they may have read that page, so they stay off until a full page load. */
export function adTagsOff(): boolean {
  return isInternalVisitor() || isSecretPage() || !isAdPage() || (window as any).ggAdStop === 1
}

export function tikTokOff(): boolean {
  return adTagsOff() || !onListedPage()
}

/** adTagsOff() as plain JS for the <head> scripts; sets `gi`. */
export const AD_TAGS_OFF_JS =
  `${INTERNAL_CHECK_JS}var gp=location.pathname.replace(/\\/$/,'')||'/',gq=location.search;` +
  `if(window.ggAdStop===1||/${SECRET_QUERY}/.test(gq)||(${JSON.stringify(AD_PAGES)}.indexOf(gp)<0&&` +
  `!(gp==='/account'&&/${CHECKOUT_RETURN}/.test(gq)&&/${CHECKOUT_ID}/.test(gq))))gi=true;`
