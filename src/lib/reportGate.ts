/**
 * Report gate — the ONE place the website decides whether a report button
 * runs or sends the person to the upgrade screen (owner 11/30).
 *
 * Reports are Premium-only. A Basic State subscriber SEES every report
 * button a Premium subscriber sees (Find Comps, Add Comp, + Report, Add All
 * to Report, Reports, Download / Email), but pressing any of them opens the
 * existing "Upgrade to Premium" confirmation on the subscription page
 * instead of doing the action — nothing is added to a report and no report
 * is built.
 *
 * Who may run reports is exactly the backend's has_premium_access(), which
 * GET /api/auth/me sends as `can_use_reports` (premium_state subscribers,
 * admin access overrides, staff, firm members). The four staff/firm
 * account_types are also allowed by role so they never lose reports if the
 * flag is missing.
 *
 * The server has the last word: any report call that comes back 403
 * "premium required" opens the same upgrade screen (see noteReportResponse,
 * called from fetchWithAuth for every response).
 *
 * No imports on purpose, so `node src/lib/reportGate.test.mts` runs it.
 */

/** The upgrade screen Basic State users already use: the app's "Upgrade to
 *  Premium State" button and the Account page link here, and the page opens
 *  its upgrade confirmation straight away. */
export const REPORT_UPGRADE_PATH = '/account/subscription?upgrade=premium'

export const REPORT_ROLES = ['groundgoat_admin', 'groundgoat_sales', 'groundgoat_sales_manager', 'firm_admin', 'firm_user']

export type ReportDecision = 'allow' | 'upgrade'

/** What a report button does for this /api/auth/me payload.
 *  Unknown user (not loaded yet, or /me failed) = allow: the server decides,
 *  and a 403 from it still lands on the upgrade screen.
 *
 *  `state` (owner 11/30, mixed plans): the 2-letter state of the tract or
 *  parcel the button is on, when the screen knows it. /me's `report_states`
 *  lists the ONLY states reports may be made in (the person's Premium
 *  states); a button on ground in any other state opens the upgrade screen
 *  even when the person has Premium somewhere else. No state, or no
 *  `report_states` list (older server, staff, firm) = the plan-wide answer. */
export function reportDecision(me: unknown, state?: string | null): ReportDecision {
  if (me == null || typeof me !== 'object') return 'allow'
  const m = me as { account_type?: unknown; can_use_reports?: unknown; report_states?: unknown }
  if (typeof m.account_type === 'string' && REPORT_ROLES.includes(m.account_type)) return 'allow'
  if (m.can_use_reports !== true) return 'upgrade'
  const st = normalizeState(state)
  if (st && Array.isArray(m.report_states)) {
    const allowed = m.report_states.map((s) => normalizeState(String(s)))
    if (!allowed.includes(st)) return 'upgrade'
  }
  return 'allow'
}

const STATE_NAMES: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO',
  connecticut: 'CT', delaware: 'DE', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID',
  illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA',
  maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN',
  mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV',
  'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY',
  'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR',
  pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD',
  tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA',
  'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY',
}

/** 'Iowa' / 'ia' / 'IA' -> 'IA'; anything unrecognised -> null (= unknown). */
export function normalizeState(state: unknown): string | null {
  if (typeof state !== 'string') return null
  const s = state.trim()
  if (!s) return null
  if (s.length === 2) return s.toUpperCase()
  return STATE_NAMES[s.toLowerCase()] || null
}

/** True when a response body is the server's "reports need Premium" 403.
 *  Accepts the standard body ({detail: {code: "premium_required", ...}}),
 *  a flat {code|error: "premium_required"}, and the older plain-text
 *  details ("... Premium State ..."). */
export function isPremiumRequired(status: number, body: unknown): boolean {
  if (status !== 403) return false
  const b = (body && typeof body === 'object') ? body as Record<string, any> : null
  const d = b ? b.detail : body
  const codes = [b?.code, b?.error, d?.code, d?.error, d?.reason]
  if (codes.some((c) => typeof c === 'string' && /premium|upgrade/i.test(c))) return true
  const text = typeof d === 'string' ? d : typeof d?.message === 'string' ? d.message : typeof b?.message === 'string' ? b.message : ''
  return /premium/i.test(text)
}

/** Report endpoints whose 403 means "upgrade". Status polls of the report
 *  queue (GET /api/reports/jobs, GET /api/reports/jobs/{id}) are left out on
 *  purpose: they run in the background on every page and must never move
 *  the person. Admin and crash-report routes are not reports. */
export function isReportCall(url: string, method?: string): boolean {
  let path = url
  try { path = new URL(url, 'http://x').pathname } catch { /* keep raw */ }
  if (!/report|comparables|market-analysis/i.test(path)) return false
  if (/\/api\/admin\//.test(path) || /crash-report/.test(path)) return false
  const m = (method || 'GET').toUpperCase()
  // Comparables reads (owner 11/30): the comp map / Find Comps answer a
  // Basic user with 403 premium_required — open the upgrade screen rather
  // than show an empty comp map. Only ever fired by a person's own action.
  if (m === 'GET' && /^\/api\/(comparables|listings\/comparables|market-analysis)(\/|$)/.test(path)) return true
  if (m === 'GET' && !/\/download$/.test(path)) return false
  return true
}

// ── Runtime: the signed-in user, remembered from /api/auth/me ──────────────
let knownUser: unknown = null
let upgradeOpening = false

/** fetchWithAuth calls this with every /api/auth/me payload. */
export function rememberReportUser(me: unknown): void { knownUser = me }

/** Opens the upgrade screen (once, even if several buttons fire together). */
export function openReportUpgrade(): void {
  if (typeof window === 'undefined' || upgradeOpening) return
  if (window.location.pathname.startsWith('/account/subscription')) return
  upgradeOpening = true
  window.location.assign(REPORT_UPGRADE_PATH)
  // A blocked navigation must not leave every later click dead.
  setTimeout(() => { upgradeOpening = false }, 3000)
}

/** Click guard: true = go ahead; false = the upgrade screen is opening, do
 *  nothing. Pass the /me payload when the screen has it; otherwise the last
 *  one fetchWithAuth saw is used. */
export function guardReport(me?: unknown, state?: string | null): boolean {
  if (reportDecision(me === undefined || me === null ? knownUser : me, state) === 'allow') return true
  openReportUpgrade()
  return false
}

/** Same as guardReport, for screens that may not have loaded /me yet (the
 *  stand-alone report pages): asks /me first when nothing is known. */
export async function ensureReportAccess(state?: string | null): Promise<boolean> {
  if (knownUser == null) {
    try {
      const { fetchWithAuth } = await import('./fetchWithAuth')
      const res = await fetchWithAuth(`${process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'}/api/auth/me`)
      if (res.ok) knownUser = await res.json()
    } catch { /* unknown = allow; the server still says no */ }
  }
  return guardReport(undefined, state)
}

/** Called by fetchWithAuth for every response: remembers /me, and turns a
 *  report call's "premium required" 403 into the upgrade screen. Reads a
 *  clone, so the caller's own handling is untouched. */
export function noteReportResponse(url: string, method: string | undefined, res: Response): void {
  try {
    const path = (() => { try { return new URL(url, 'http://x').pathname } catch { return url } })()
    if (res.ok && /\/api\/auth\/me$/.test(path) && (method || 'GET').toUpperCase() === 'GET') {
      res.clone().json().then(rememberReportUser).catch(() => {})
      return
    }
    if (res.status === 403 && isReportCall(url, method)) {
      res.clone().json().catch(() => null).then((body) => {
        if (isPremiumRequired(403, body)) openReportUpgrade()
      })
    }
  } catch { /* never break the caller */ }
}
