// Manage Users filters (owner 12/21): Plan (Premium, Basic, Management Firm,
// Ground Goat Staff, None) and Next payment (date range + quick picks).
//
// The server decides each person's plan group and next payment
// (admin_user_plan.py) and does the filtering, sorting and counting; this
// file only builds the request, works out the quick-pick days in US Central
// (the business time zone every admin date uses) and words the cells.
// Import-free so node can run its test directly: the page passes in the
// site's one date helper (billDate) and its BUSINESS_TIME_ZONE.
type DayFormatter = (value: unknown, style?: 'long' | 'short' | 'monthDay') => string | null

export type PlanGroup = 'premium' | 'basic' | 'firm' | 'staff' | 'none'
export type PlanFilter = 'all' | PlanGroup

// Exactly the owner's choices, in his order.
export const PLAN_FILTERS: { value: PlanFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'premium', label: 'Premium' },
  { value: 'basic', label: 'Basic' },
  { value: 'firm', label: 'Management Firm' },
  { value: 'staff', label: 'Ground Goat Staff' },
  { value: 'none', label: 'None' },
]

export type NextPaymentKind =
  | 'charge' | 'trial_ends' | 'past_due' | 'ends' | 'not_billed'
  | 'firm_pays' | 'free' | 'staff' | 'none'

export interface NextPayment {
  kind: NextPaymentKind
  date: string | null        // 'YYYY-MM-DD', a US Central calendar day
  // Exactly what will be charged next (owner 12/21): Stripe's upcoming
  // invoice (plan + pending seat changes - coupons - credit + tax) or Apple's
  // renewal price; null = not a payment, or not known (why_unknown says why).
  amount: number | null
  // The plan's own price per cycle; shown beside the next charge when the
  // two differ ("then $2,507.43 per year").
  recurring_amount?: number | null
  amount_source?: string | null        // where the amount was read
  amount_source_label?: string | null  // the same, in plain words
  currency?: string | null
  notes?: string[]
  why_unknown?: string | null
  source: string | null      // 'stripe' | 'apple' | 'mixed' | null
  billing_cycle: string | null
}

export interface ListSummary {
  users: number
  upcoming_payments: number
  known_amount_total: number
  amount_unknown: number
  past_due: number
}

export interface UserListFilters {
  search: string
  accountType: string        // 'all' or an account_type
  plan: PlanFilter
  from: string               // 'YYYY-MM-DD' or ''
  to: string
  pastDueOnly: boolean
  sortByNextPayment: boolean
  sortDir: 'asc' | 'desc'
}

/** Query string for GET /api/admin/users ('' when no filter is set). */
export function userListQuery(f: UserListFilters): string {
  const p = new URLSearchParams()
  const q = f.search.trim()
  if (q) p.set('search', q)
  if (f.accountType && f.accountType !== 'all') p.set('account_type', f.accountType)
  if (f.plan !== 'all') p.set('plan', f.plan)
  if (f.from) p.set('next_payment_from', f.from)
  if (f.to) p.set('next_payment_to', f.to)
  if (f.pastDueOnly) p.set('past_due', 'true')
  if (f.sortByNextPayment) {
    p.set('sort', 'next_payment')
    p.set('sort_dir', f.sortDir)
  }
  const s = p.toString()
  return s ? `?${s}` : ''
}

// ── Quick picks, as whole US Central days ────────────────────────────────

/** Today's calendar day in US Central, as [year, month (1-12), day]. */
export function centralToday(now: Date, timeZone: string): [number, number, number] {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: 'numeric', day: 'numeric',
  }).formatToParts(now)
  const n = (t: string) => Number(parts.find(p => p.type === t)?.value)
  return [n('year'), n('month'), n('day')]
}

function iso(y: number, m: number, d: number): string {
  // Calendar arithmetic at UTC noon: no zone or daylight-saving shift.
  const dt = new Date(Date.UTC(y, m - 1, d, 12))
  return dt.toISOString().slice(0, 10)
}

export type QuickPick = 'next7' | 'next30' | 'thisMonth' | 'nextMonth'

export const QUICK_PICKS: { value: QuickPick; label: string }[] = [
  { value: 'next7', label: 'Next 7 days' },
  { value: 'next30', label: 'Next 30 days' },
  { value: 'thisMonth', label: 'This month' },
  { value: 'nextMonth', label: 'Next month' },
]

/** [from, to] for a quick pick, both days included. "Next 7 days" = today
 * and the 6 days after it (7 days in all); "Next 30 days" likewise. */
export function quickPickRange(pick: QuickPick, now: Date, timeZone: string): [string, string] {
  const [y, m, d] = centralToday(now, timeZone)
  switch (pick) {
    case 'next7': return [iso(y, m, d), iso(y, m, d + 6)]
    case 'next30': return [iso(y, m, d), iso(y, m, d + 29)]
    case 'thisMonth': return [iso(y, m, 1), iso(y, m + 1, 0)]
    case 'nextMonth': return [iso(y, m + 1, 1), iso(y, m + 2, 0)]
  }
}

/** Which quick pick (if any) the current from/to equal — for highlighting. */
export function activeQuickPick(from: string, to: string, now: Date, timeZone: string): QuickPick | null {
  for (const { value } of QUICK_PICKS) {
    const [a, b] = quickPickRange(value, now, timeZone)
    if (a === from && b === to) return value
  }
  return null
}

/** Whole days from today (US Central) to a 'YYYY-MM-DD' day; 0 = today. */
export function daysUntil(day: string, now: Date, timeZone: string): number {
  const [y, m, d] = centralToday(now, timeZone)
  const [ty, tm, td] = day.slice(0, 10).split('-').map(Number)
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(y, m - 1, d)) / 86400000)
}

// ── Wording ──────────────────────────────────────────────────────────────

export function money(v: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(v) // num-ok: bill amount (Manage Users branch: annotate only)
}

/** "per year" / "per month" for the plan's own price. */
function perCycle(cycle: string | null | undefined): string {
  return cycle === 'annual' ? 'per year' : cycle === 'monthly' ? 'per month' : 'per cycle'
}

/** "then $2,507.43 per year" when the next charge is not the plan's own
 * price (pending seat changes, a credit, a one-off item), else null. */
export function thenLine(np: NextPayment | null | undefined): string | null {
  if (!np || np.amount == null || np.recurring_amount == null) return null
  if (Math.round(np.amount * 100) === Math.round(np.recurring_amount * 100)) return null
  return `then ${money(np.recurring_amount)} ${perCycle(np.billing_cycle)}`
}

/** Where the amount came from, for a hover title (null when nothing to say). */
export function sourceTitle(np: NextPayment | null | undefined): string | null {
  if (!np) return null
  const parts: string[] = []
  if (np.amount_source_label) parts.push(`Amount: ${np.amount_source_label}`)
  if (np.amount == null && np.why_unknown) parts.push(`Amount not known: ${np.why_unknown}`)
  const n = np.notes || []
  if (n.includes('pending_changes')) parts.push('Includes changes waiting on the next bill')
  if (n.includes('price_increase_not_accepted')) parts.push('Apple price increase not yet accepted by the customer')
  if (n.includes('grace_period')) parts.push('Apple grace period: still has access while Apple retries')
  if (n.some(x => x.endsWith('_offer') || x === 'offer_code')) parts.push('On an Apple offer')
  return parts.length ? parts.join(' · ') : null
}

/** The Next payment cell: a main line, an optional small line, and a tone. */
export function nextPaymentCell(np: NextPayment | null | undefined, billDate: DayFormatter): {
  main: string; sub: string | null; tone: 'normal' | 'muted' | 'warn' | 'bad'; then?: string | null; title?: string | null
} {
  if (!np) return { main: '–', sub: null, tone: 'muted' }
  const day = np.date ? billDate(np.date, 'short') : null
  const amt = np.amount != null ? money(np.amount) : null
  const extra = { then: thenLine(np), title: sourceTitle(np) }
  switch (np.kind) {
    case 'charge':
      return { main: day || 'Date not known', sub: amt || 'Amount not known', tone: 'normal', ...extra }
    case 'trial_ends':
      return { main: day || 'Date not known', sub: `Trial ends, first charge${amt ? ` ${amt}` : ' (amount not known)'}`, tone: 'normal', ...extra }
    case 'past_due':
      return { main: 'Past due', sub: amt ? `${amt} not paid` : 'Last payment failed', tone: 'bad', ...extra }
    case 'ends':
      return { main: 'No payment', sub: day ? `Plan ends ${day}` : 'Renewal turned off', tone: 'warn' }
    case 'not_billed':
      return { main: 'No payment', sub: 'Not billed through Stripe or Apple', tone: 'muted' }
    case 'firm_pays':
      return { main: 'No payment', sub: 'Paid by the firm', tone: 'muted' }
    case 'free':
      return { main: 'No payment', sub: 'Free account', tone: 'muted' }
    case 'staff':
      return { main: 'No payment', sub: 'Staff', tone: 'muted' }
    default:
      return { main: '–', sub: null, tone: 'muted' }
  }
}

/** Kinds where the user's own plan is live (so its promo code still applies). */
export const OWN_LIVE_KINDS: NextPaymentKind[] = ['charge', 'trial_ends', 'past_due', 'ends']

/** The Price cell. Built from the same next payment the Next payment cell
 * uses (owner 12/21: one answer per row), so a past-due, trial, firm, free
 * or staff user can never show a price that says otherwise.
 * totalMonthly = the server's monthly figure for active (charged) rows. */
export function priceCell(np: NextPayment | null | undefined, totalMonthly: number): {
  text: string; tone: 'normal' | 'muted' | 'warn' | 'bad'
} {
  switch (np?.kind) {
    case 'past_due': return { text: 'Not paid', tone: 'bad' }
    case 'trial_ends': return { text: 'Trial', tone: 'warn' }
    case 'firm_pays': return { text: 'Firm pays', tone: 'muted' }
    case 'free': return { text: 'Free', tone: 'muted' }
    case 'not_billed': return { text: 'Not billed', tone: 'muted' }
    case 'charge':
    case 'ends':
      if (totalMonthly > 0) return { text: `${money(totalMonthly)}/mo`, tone: 'normal' }
      return np.kind === 'charge' ? { text: '$0', tone: 'warn' } : { text: '–', tone: 'muted' }
    default: return { text: '–', tone: 'muted' }
  }
}

/** The total line under the filters. */
export function summaryLine(s: ListSummary | null | undefined, allUsers: number): string {
  if (!s) return ''
  const parts = [`${s.users.toLocaleString('en-US')} of ${allUsers.toLocaleString('en-US')} users`] // num-ok: user counts (Manage Users branch: annotate only)
  if (s.upcoming_payments > 0) {
    const pay = `${s.upcoming_payments.toLocaleString('en-US')} upcoming payment${s.upcoming_payments === 1 ? '' : 's'}` // num-ok: payment counts (Manage Users branch: annotate only)
    const known = s.upcoming_payments - s.amount_unknown
    let total = `${money(s.known_amount_total)}`
    if (s.amount_unknown > 0) {
      total += known > 0
        ? ` from ${known.toLocaleString('en-US')} (${s.amount_unknown.toLocaleString('en-US')} amount${s.amount_unknown === 1 ? '' : 's'} not known)` // num-ok: payment counts (Manage Users branch: annotate only)
        : ` (${s.amount_unknown.toLocaleString('en-US')} amount${s.amount_unknown === 1 ? '' : 's'} not known)` // num-ok: payment counts (Manage Users branch: annotate only)
    }
    parts.push(`${pay}: ${total}`)
  } else {
    parts.push('no upcoming payments')
  }
  if (s.past_due > 0) parts.push(`${s.past_due.toLocaleString('en-US')} past due`) // num-ok: payment counts (Manage Users branch: annotate only)
  return parts.join(' · ')
}

/** The customer's own next charge, in their words — the website account
 * page and the app's subscription screen say exactly this (same server
 * figure, same wording). null when there is nothing to say. */
export function nextChargeLine(np: NextPayment | null | undefined, billDate: DayFormatter): string | null {
  if (!np) return null
  const day = np.date ? billDate(np.date, 'short') : null
  const amt = np.amount != null ? money(np.amount) : null
  const then = thenLine(np)
  const tail = then ? ` · ${then}` : ''
  switch (np.kind) {
    case 'charge':
      if (!amt) return day ? `Renews ${day}` : null
      return `Next charge ${amt}${day ? ` on ${day}` : ''}${tail}`
    case 'trial_ends':
      return `Free trial ends${day ? ` ${day}` : ''}${amt ? ` · first charge ${amt}` : ''}${tail}`
    case 'past_due':
      return `Payment failed${amt ? ` · ${amt} due` : ''} · update your payment method`
    case 'ends':
      return `Renewal is off · plan ends${day ? ` ${day}` : ''}`
    case 'firm_pays':
      return 'Paid by your firm'
    case 'free':
      return 'Free account · nothing is charged'
    default:
      return null
  }
}
