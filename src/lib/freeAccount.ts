// Free accounts (owner 12/17). Ground Goat staff can make a person a FREE
// Basic or Premium account: every state, no card, no end date unless one is
// set. The server says so on:
//   GET /api/auth/me            free_account: 'basic_state' | 'premium_state'
//                               (left out when not free), free_account_expires_at,
//                               nationwide_plan true (trial_eligible is checkout's answer)
//   GET /api/subscriptions/areas free_account (same), manual_access true;
//                               `areas` lists only the person's REAL rows
//   GET /api/subscriptions      + one synthetic row is_free_account true,
//                               payment_source 'none', monthly_price null
// A free account must never see a paywall, trial, price, renewal date or
// billing prompt. Import-free so node can test it directly.

export type FreeTier = 'basic_state' | 'premium_state'

export const FREE_TIER_OPTIONS: { value: FreeTier; label: string }[] = [
  { value: 'basic_state', label: 'Basic' },
  { value: 'premium_state', label: 'Premium' },
]

const asTier = (v: unknown): FreeTier | null => (v === 'basic_state' || v === 'premium_state' ? v : null)

/** The free tier from /me and/or /areas (either is enough), else null. */
export function freeTier(...sources: unknown[]): FreeTier | null {
  for (const s of sources) {
    if (!s || typeof s !== 'object') continue
    const t = asTier((s as { free_account?: unknown }).free_account)
    if (t) return t
  }
  return null
}

/** "Basic" / "Premium". */
export function freeTierName(tier: FreeTier): string {
  return tier === 'premium_state' ? 'Premium' : 'Basic'
}

/** What the person reads on Account / Subscription:
 *  "Free account — Premium, every state" (+ " until January 17, 2027"). */
export function freeAccountLine(tier: FreeTier, expiresOn?: string | null): string {
  return `Free account — ${freeTierName(tier)}, every state${expiresOn ? ` until ${expiresOn}` : ''}`
}

/** A /api/subscriptions row that is the free account's synthetic row. */
export function isFreeAccountRow(row: unknown): boolean {
  return !!row && typeof row === 'object' && (row as { is_free_account?: unknown }).is_free_account === true
}

/** Has a plan at all (account page banner, sign-in routing): firm/staff
 *  unlimited, a free account, or a live real row. */
export function hasAnyPlan(areasData: unknown, me?: unknown): boolean {
  if (!areasData || typeof areasData !== 'object') return freeTier(me) !== null
  const d = areasData as { unlimited?: unknown; areas?: unknown }
  if (d.unlimited === true) return true
  if (freeTier(areasData, me)) return true
  const rows = Array.isArray(d.areas) ? d.areas : []
  return rows.some((a) => a && typeof a === 'object' && ['active', 'trialing'].includes((a as { status?: unknown }).status as string))
}

// ---- admin ----------------------------------------------------------------

export interface FreeAccountFields {
  free_account?: string | null
  free_account_active?: boolean
  free_account_reason?: string | null
  free_account_expires_at?: string | null
  /** From GET /api/admin/free-accounts (or a grant answer): the server's
   *  sentences for each paid plan that still renews, and who bills it. */
  still_billed?: string[]
  still_billed_platforms?: string[]
}

/** Users-list marker: "Free account — Premium" (+ " (ended)" once past its
 *  end date), or null when the person is not a free account. */
export function freeAccountMarker(u: FreeAccountFields | null | undefined): string | null {
  const t = asTier(u?.free_account)
  if (!t) return null
  return `Free account — ${freeTierName(t)}${u?.free_account_active === false ? ' (ended)' : ''}`
}

/** Refused by the server for these (and for the admin's own account). */
export const FREE_ACCOUNT_REFUSED_TYPES = ['firm_admin', 'firm_user', 'groundgoat_admin', 'groundgoat_sales', 'groundgoat_sales_manager']

/** Why the control cannot be used for this person, or null. */
export function freeAccountBlockedReason(accountType: unknown, isSelf: boolean): string | null {
  if (isSelf) return 'You cannot make your own account free.'
  if (typeof accountType === 'string' && FREE_ACCOUNT_REFUSED_TYPES.includes(accountType)) {
    return 'Free accounts are for individual people, not staff or firm accounts.'
  }
  return null
}

/** PUT body, or an error sentence. The date input gives YYYY-MM-DD; the
 *  grant covers that whole day (end of day UTC), like the access override. */
export function freeAccountRequest(tier: string, reason: string, endDate: string):
  { body: { tier: FreeTier; reason: string; expires_at?: string } } | { error: string } {
  const t = asTier(tier)
  if (!t) return { error: 'Choose Basic or Premium.' }
  const r = (reason || '').trim()
  if (!r) return { error: 'A reason is required. It is the only record of why this account is free.' }
  const d = (endDate || '').trim()
  if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return { error: 'Pick an end date, or leave it blank for no end date.' }
  return { body: { tier: t, reason: r, ...(d ? { expires_at: `${d}T23:59:59Z` } : {}) } }
}

/** 'apple' / 'stripe' of a grant / list item's paid_subscriptions, in order, once each. */
export function stillBilledPlatforms(answer: unknown): string[] {
  const v = answer && typeof answer === 'object' ? (answer as { paid_subscriptions?: unknown }).paid_subscriptions : null
  const out: string[] = []
  if (!Array.isArray(v)) return out
  for (const p of v) {
    const k = p && typeof p === 'object' ? (p as { platform?: unknown }).platform : null
    if ((k === 'apple' || k === 'stripe') && !out.includes(k)) out.push(k)
  }
  return out
}

/** The still-billed fields of a grant answer or a free-accounts list item. */
export function stillBilledFields(item: unknown): { still_billed: string[]; still_billed_platforms: string[] } {
  return { still_billed: stillBilledLines(item), still_billed_platforms: stillBilledPlatforms(item) }
}

/** GET /api/admin/free-accounts → { user_id: still-billed fields } for every
 *  listed person (empty lists when nothing still bills). */
export function stillBilledIndex(answer: unknown): Record<string, { still_billed: string[]; still_billed_platforms: string[] }> {
  const items = answer && typeof answer === 'object' ? (answer as { free_accounts?: unknown }).free_accounts : null
  const out: Record<string, { still_billed: string[]; still_billed_platforms: string[] }> = {}
  if (!Array.isArray(items)) return out
  for (const it of items) {
    const id = it && typeof it === 'object' ? (it as { user_id?: unknown }).user_id : null
    if (typeof id === 'string' && id) out[id] = stillBilledFields(it)
  }
  return out
}

/** Show the amber still-billed warning: a free account in effect AND a paid
 *  plan still set to renew. */
export function showStillBilled(u: FreeAccountFields | null | undefined): boolean {
  return !!asTier(u?.free_account) && u?.free_account_active !== false && (u?.still_billed?.length ?? 0) > 0
}

/** Users-list amber marker: "Still billed by Apple until cancelled"
 *  ("by Stripe", "by Apple and Stripe"), or null. */
export function stillBilledMarker(u: FreeAccountFields | null | undefined): string | null {
  if (!showStillBilled(u)) return null
  const names = (u?.still_billed_platforms || []).map((p) => (p === 'apple' ? 'Apple' : 'Stripe'))
  return `Still billed${names.length ? ` by ${names.join(' and ')}` : ''} until cancelled`
}

/** The grant answer's still_billed sentences (plain strings only). */
export function stillBilledLines(answer: unknown): string[] {
  const v = answer && typeof answer === 'object' ? (answer as { still_billed?: unknown }).still_billed : null
  return Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.trim() !== '') : []
}
