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

export const WEBSITE_MSG = "Enter your firm's website, like yourfirm.com"
export const PHONE_MSG = "Enter your firm's phone number, 10 digits, like (555) 123-4567"
const HOST = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

/** Owner 12/13: the firm website is required and must be a real web
 *  address. Same rules as the server (firm_record.normalize_website), so
 *  the person sees the problem as they type. null = fine. */
export function firmWebsiteProblem(raw: string | null | undefined): string | null {
  const v = (raw || '').trim()
  if (!v) return WEBSITE_MSG
  if (v.includes('@')) return `That looks like an e-mail address. ${WEBSITE_MSG}`
  if (/\s/.test(v) || v.length > 255) return WEBSITE_MSG
  if (!/^https?:\/\//i.test(v) && v.includes('://')) return WEBSITE_MSG
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`)
    const host = u.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '')
    if (u.port || u.username || u.password || !HOST.test(host)) return WEBSITE_MSG
  } catch {
    return WEBSITE_MSG
  }
  return null
}

/** Owner 12/13: firm phone required, a US 10-digit number (a leading 1 is
 *  fine), same rule as the server's normalize_us_phone. null = fine. */
export function firmPhoneProblem(raw: string | null | undefined): string | null {
  let d = (raw || '').replace(/\D/g, '')
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1)
  if (d.length !== 10 || '01'.includes(d[0]) || '01'.includes(d[3])) return PHONE_MSG
  return null
}

/** Show a saved +12175550142 as (217) 555-0142. */
export function phoneLabel(raw: string | null | undefined): string {
  const d = (raw || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : (raw || '')
}
