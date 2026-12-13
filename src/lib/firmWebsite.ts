/**
 * A firm's website as typed on the sign-up form, made safe to link and
 * short to read on Admin > Users (owner 12/13).
 */

/** A link that always leaves the site: "farmfirm.com" -> "https://farmfirm.com".
 *  Anything that is not a plain web address gives '' (no link). */
export function websiteHref(raw: string | null | undefined): string {
  const v = (raw || '').trim()
  if (!v) return ''
  const withScheme = /^https?:\/\//i.test(v) ? v : `https://${v}`
  try {
    const u = new URL(withScheme)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return ''
    if (!u.hostname.includes('.')) return ''
    return u.toString()
  } catch {
    return ''
  }
}

/** What to show: "https://www.farmfirm.com/" -> "farmfirm.com". */
export function websiteLabel(raw: string | null | undefined): string {
  const v = (raw || '').trim()
  return v.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/+$/, '')
}
