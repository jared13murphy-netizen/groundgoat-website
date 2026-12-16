/**
 * The server's plan switches, as the website reads them (CONTRACT §1, §2.1).
 *
 * GET /api/pricing (public, cached 60 s) says:
 *   nationwide               Basic and Premium cover every U.S. state (no
 *                            add-a-state, one price per plan).
 *   firm.per_user_pricing    Management Firm is priced per user, monthly or
 *                            annual, with no user cap.
 * The server is the only switch. The website never decides on its own: if
 * the answer cannot be read, the last answer this browser saw is used, else
 * OFF (today's behaviour).
 *
 * For a signed-in subscriber, /api/auth/me `nationwide_plan` (and
 * /api/subscriptions/areas `nationwide`) is the answer for THEIR plan; this
 * file only parses the public switch and does the firm price math.
 *
 * No imports on purpose, so `node src/lib/planSwitch.test.mts` runs it.
 */

export type Cycle = 'monthly' | 'annual'

/** Firm priced per user (switch ON). Prices are per user per cycle. */
export interface FirmPerUser {
  perUser: true
  firstUsers: number
  trialDays: number
  monthly: { first: number; additional: number }
  annual: { first: number; additional: number }
}

/** Firm on today's price (switch OFF): an annual base for the first users,
 *  plus a price per extra user per year, up to a cap. */
export interface FirmLegacy {
  perUser: false
  annualBase: number
  annualPerAdditionalUser: number
  includedUsers: number
  maxUsers: number | null
  trialDays: number
}

export type FirmPricing = FirmPerUser | FirmLegacy

export interface PlanSwitch {
  nationwide: boolean
  firm: FirmPricing
}

/** The public switch as it came from the server (firm null = the server sent
 *  no usable firm block; the caller fills in its own list price). */
export interface ParsedPricing {
  nationwide: boolean
  firm: FirmPricing | null
}

export const PRICING_CACHE_KEY = 'gg_pricing_switch_v1'

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Reads a GET /api/pricing body. Anything unreadable = null (use the cache,
 *  else OFF). An older server without `nationwide` reads as OFF. */
export function parsePricing(body: unknown): ParsedPricing | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const b = body as Record<string, any>
  const nationwide = b.nationwide === true
  let firm: FirmPricing | null = null
  const f = b.firm && typeof b.firm === 'object' ? b.firm as Record<string, any> : null
  if (f && f.per_user_pricing === true) {
    const m1 = num(f.monthly?.first_user_price), m2 = num(f.monthly?.additional_user_price)
    const a1 = num(f.annual?.first_user_price), a2 = num(f.annual?.additional_user_price)
    if (m1 != null && m2 != null && a1 != null && a2 != null) {
      firm = {
        perUser: true,
        firstUsers: num(f.first_users) ?? 3,
        trialDays: num(f.trial_days) ?? 30,
        monthly: { first: m1, additional: m2 },
        annual: { first: a1, additional: a2 },
      }
    }
  } else if (f) {
    const base = num(f.annual_base), extra = num(f.annual_per_additional_user)
    if (base != null && extra != null) {
      firm = {
        perUser: false,
        annualBase: base,
        annualPerAdditionalUser: extra,
        includedUsers: num(f.included_users) ?? 3,
        maxUsers: f.max_users === null ? null : (num(f.max_users) ?? 10),
        trialDays: num(f.trial_days) ?? 30,
      }
    }
  }
  return { nationwide, firm }
}

/** The switch with the firm block filled in (the server's, else the
 *  website's own list price for today's plan). */
export function resolveSwitch(parsed: ParsedPricing | null, legacyFirm: FirmLegacy): PlanSwitch {
  return { nationwide: parsed?.nationwide === true, firm: parsed?.firm || legacyFirm }
}

// ── Firm price math (per-user) ────────────────────────────────────────────
// Same rule as the server's firm_pricing.firm_line_items: the first users
// at the first-user price, every user after that at the additional price.

const cents = (n: number) => Math.round(n * 100) / 100

export interface FirmLine { label: string; quantity: number; unitPrice: number; amount: number }

export function firmLines(users: number, cycle: Cycle, firm: FirmPerUser): FirmLine[] {
  const n = Math.max(1, Math.floor(users))
  const p = firm[cycle]
  const first = Math.min(n, firm.firstUsers)
  const rest = Math.max(0, n - firm.firstUsers)
  const lines: FirmLine[] = [{
    label: first === 1 ? 'User 1' : `Users 1–${first}`,
    quantity: first, unitPrice: p.first, amount: cents(first * p.first),
  }]
  if (rest > 0) lines.push({ label: 'Additional users', quantity: rest, unitPrice: p.additional, amount: cents(rest * p.additional) })
  return lines
}

export function firmTotal(users: number, cycle: Cycle, firm: FirmPricing): number {
  if (firm.perUser) return cents(firmLines(users, cycle, firm).reduce((s, l) => s + l.amount, 0))
  const extra = Math.max(0, Math.floor(users) - firm.includedUsers)
  return cents(firm.annualBase + extra * firm.annualPerAdditionalUser)
}

/** Price of ONLY the extra users bought now to fill later (sign-up Team
 *  step), after `namedUsers` (admin + team members added): "None" at 0, else
 *  "2 × $40.00/mo + 1 × $30.00/mo". The Order Summary prices every user. */
export function firmExtraUsersHint(namedUsers: number, extra: number, cycle: Cycle, firm: FirmPerUser): string {
  const n = Number.isFinite(extra) && extra > 0 ? Math.floor(extra) : 0
  if (n === 0) return 'None'
  const p = firm[cycle]
  const atFirst = Math.max(0, Math.min(n, firm.firstUsers - Math.max(0, Math.floor(namedUsers))))
  const parts: string[] = []
  if (atFirst > 0) parts.push(`${atFirst} × ${money(p.first, { cents: true })}/${cycleShort(cycle)}`)
  if (n - atFirst > 0) parts.push(`${n - atFirst} × ${money(p.additional, { cents: true })}/${cycleShort(cycle)}`)
  return parts.join(' + ')
}

/** What one more user costs, per cycle, once the firm has `users` users. */
export function firmNextUserPrice(users: number, cycle: Cycle, firm: FirmPerUser): number {
  return users < firm.firstUsers ? firm[cycle].first : firm[cycle].additional
}

/** The site's one money format. "$40" / "$29.99" / "$2,400" on price cards;
 *  { cents: true } -> "$40.00" for every bill, charge and quote (owner 12/16:
 *  "$35 charged today" must read "$35.00"). */
export function money(n: number | null | undefined, opts?: { cents?: boolean }): string {
  // Null-safe: a figure the server could not give shows as a dash.
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—'
  const whole = Number.isInteger(n) && !opts?.cents
  return `$${whole ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export const cycleShort = (cycle: Cycle) => (cycle === 'monthly' ? 'mo' : 'yr')
export const cycleWord = (cycle: Cycle) => (cycle === 'monthly' ? 'month' : 'year')

/** The firm price as a pricing card shows it. Per user: the first-user price
 *  per user, with the after-that price underneath. Today's plan: the annual
 *  base with the per-extra-user price (and the cap, when there is one). */
export function firmPriceDisplay(firm: FirmPricing, cycle: Cycle): { amount: string; unit: string; note: string; billed: string } {
  if (firm.perUser) {
    const p = firm[cycle]
    return {
      amount: money(p.first),
      unit: `${cycleWord(cycle)} per user`,
      note: `first ${firm.firstUsers} users · ${money(p.additional)}/${cycleShort(cycle)} for each user after that · no limit`,
      billed: cycle === 'monthly' ? 'Billed monthly' : 'Billed annually',
    }
  }
  const perMonth = cents(firm.annualPerAdditionalUser / 12)
  return {
    amount: money(firm.annualBase),
    unit: 'year',
    note: `${firm.includedUsers} team members included · +${money(perMonth)}/mo per user after ${firm.includedUsers}${firm.maxUsers ? ` (up to ${firm.maxUsers})` : ''}, billed annually`,
    billed: 'Billed annually',
  }
}

/** The firm price for exactly `users` users, worded from the same lines
 *  as the bill (firmLines): 1-3 users -> only the first-user rate; 4+ ->
 *  both rates. Never mentions a rate nobody is billed at. */
export function firmRateHint(users: number, cycle: Cycle, firm: FirmPerUser): string {
  const unit = cycleShort(cycle)
  return firmLines(users, cycle, firm)
    .map((l) => `${l.quantity} × ${money(l.unitPrice, { cents: true })}/${unit} (${l.label.toLowerCase()})`)
    .join(' + ')
}

/** Both per-user rates in one phrase, so no button or headline implies the
 *  first-user price for every user: "$40/month per user for the first 3,
 *  $30 for each one after". */
export function firmRates(firm: FirmPerUser, cycle: Cycle): string {
  const p = firm[cycle]
  return `${money(p.first)}/${cycleWord(cycle)} per user for the first ${firm.firstUsers}, ${money(p.additional)} for each one after`
}

// ── Coverage wording (tied to the switch, CONTRACT I5) ────────────────────

/** Display names never change with the switch (CONTRACT I5). */
export const PLAN_LABELS: Record<string, string> = {
  basic_state: 'Basic',
  premium_state: 'Premium',
  firm: 'Management Firm',
}

export function planLabel(type: string | null | undefined): string {
  if (!type) return ''
  return PLAN_LABELS[type] || (type === 'county' ? 'County' : type === 'state' ? 'State' : type)
}

/** The price line under a Basic/Premium price. */
export function statePlanPriceNote(nationwide: boolean, cycle: Cycle, additional: number, maxStates: number): string {
  if (nationwide) return 'every U.S. state'
  return `first state · +${money(additional)}/${cycleShort(cycle)} each additional state (up to ${maxStates})`
}

/** Users a new firm is billed for at sign-up (per-user pricing): the admin,
 *  each team member added, and any extra seats chosen. Sent as `paid_users`
 *  on POST /api/auth/firm-checkout; the summary prices exactly this many. */
export function firmPaidUsers(teamMembers: number, extraSeats: number): number {
  const whole = (n: number) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0)
  return 1 + whole(teamMembers) + whole(extraSeats)
}
