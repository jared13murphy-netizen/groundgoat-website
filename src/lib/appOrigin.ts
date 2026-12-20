// A browser tab the Ground Goat app opened (12/20, backend CONTRACT §3-4).
// The app's magic link carries &app=android|ios; the tab remembers it so a
// Stripe checkout finished there ends on "You're all set" with a button back
// to the app, instead of leaving the person on the website account page
// after the app told them "You'll come right back here".
// Import-free so node can test it directly.

export type AppPlatform = 'android' | 'ios'

export const APP_ORIGIN_KEY = 'gg_app_origin'
// Android package / custom scheme (app.json: android.package, expo.scheme).
const ANDROID_PACKAGE = 'com.groundgoat.app'
const ANDROID_SCHEME = 'landresult'
// iOS custom scheme (ios Info.plist CFBundleURLTypes; same as /go uses).
const IOS_SCHEME = 'com.landresult.landresult'

export function appPlatform(v: unknown): AppPlatform | null {
  return v === 'android' || v === 'ios' ? v : null
}

/** Remember the app for this tab (sessionStorage: this tab only). */
export function rememberAppOrigin(v: unknown): void {
  const p = appPlatform(v)
  if (!p || typeof window === 'undefined') return
  try { window.sessionStorage.setItem(APP_ORIGIN_KEY, p) } catch { /* private mode */ }
}

/** The app that opened this tab, if any. */
export function appOrigin(): AppPlatform | null {
  if (typeof window === 'undefined') return null
  try { return appPlatform(window.sessionStorage.getItem(APP_ORIGIN_KEY)) } catch { return null }
}

/** The link the "Return to the Ground Goat app" button opens. Android: an
 *  intent link (Chrome opens the app by package, and this site's account
 *  page if the app is gone). iOS: the app's own scheme.
 *  `siteOrigin` = the site the page is on (sandbox stays on sandbox, 12/20);
 *  defaults to this window's origin. */
export function appReturnUrl(p: AppPlatform, siteOrigin?: string): string {
  if (p === 'android') {
    const origin = (siteOrigin ?? (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/+$/, '')
    const fallback = `${origin}/account`
    return `intent://go?open=subscribed#Intent;scheme=${ANDROID_SCHEME};package=${ANDROID_PACKAGE};` +
      `S.browser_fallback_url=${encodeURIComponent(fallback)};end`
  }
  return `${IOS_SCHEME}://go?open=subscribed`
}
