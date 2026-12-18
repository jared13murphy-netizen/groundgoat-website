/**
 * Campaign short links (owner 12/18).
 *
 * The promo videos on social media show a short link (groundgoat.com/agents,
 * groundgoat.com/lenders). The short link page reads where the tap came from
 * (document.referrer) and sends the visitor on to the real landing page with
 * utm tags, so each campaign is counted on its own in the Command Center
 * (sent → clicked → signed up → subscribed).
 *
 * Tags already on the short link (utm_*, ref, ad click ids) win over the
 * defaults, so the owner can post e.g. /agents?utm_source=facebook.
 */

export const SHORT_LINKS: Record<string, { to: string; campaign: string }> = {
  '/agents': { to: '/premium', campaign: 'agents-video' },
  '/lenders': { to: '/management-firm', campaign: 'lenders-video' },
}

export function isShortLink(pathname: string | null | undefined): boolean {
  if (!pathname) return false
  return Object.prototype.hasOwnProperty.call(SHORT_LINKS, pathname.replace(/\/+$/, '') || '/')
}

const REFERRERS: [RegExp, string][] = [
  [/(^|\.)(facebook\.com|fb\.com)$/, 'facebook'],
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/^(t\.co|(.+\.)?x\.com|(.+\.)?twitter\.com)$/, 'x'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'linkedin'],
  [/(^|\.)youtube\.com$/, 'youtube'],
  [/(^|\.)tiktok\.com$/, 'tiktok'],
]

/** The social site a tap came from; "social" when unknown or empty. */
export function sourceFromReferrer(referrer: string): string {
  let host = ''
  try { host = new URL(referrer).hostname.toLowerCase() } catch { /* no referrer */ }
  for (const [re, source] of REFERRERS) {
    if (host && re.test(host)) return source
  }
  return 'social'
}

// Carried from the short link's own query onto the landing page.
const KEEP = /^(utm_[a-z]+|ref|fbclid|gclid|gbraid|wbraid|ttclid|li_fat_id)$/

/** Where a short link sends the visitor, or null if the path is not one. */
export function shortLinkTarget(pathname: string, search: string, referrer: string): string | null {
  const link = SHORT_LINKS[pathname.replace(/\/+$/, '') || '/']
  if (!link) return null
  const q = new URLSearchParams({
    utm_source: sourceFromReferrer(referrer),
    utm_medium: 'video',
    utm_campaign: link.campaign,
  })
  new URLSearchParams(search || '').forEach((v, k) => {
    if (v && KEEP.test(k)) q.set(k, v)
  })
  return `${link.to}?${q.toString()}`
}
