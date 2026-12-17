// The Account page badge (round 6, 12/16): the SAME label the phone app's
// Profile badge shows (mobile src/utils/nationwide.js profileBadge, mob-nw
// 1a74e15), from the same server data, so the two never differ.
//  - staff and firm people keep their role;
//  - everyone else: the plan they hold, by the server's name for it
//    (GET /api/pricing plans[tier].label: "Basic" / "Premium") for the tier
//    of their live rows (active / trialing / past_due; GET
//    /api/subscriptions/areas returns exactly those rows). Premium wins when
//    both are live. No live plan: "No plan".
// Import-free so node can run its tests directly.

const ROLE_BADGES: Record<string, string> = {
  groundgoat_admin: 'Admin',
  groundgoat_sales: 'Sales Rep',
  groundgoat_sales_manager: 'Sales Manager',
  firm_admin: 'Firm Admin',
  firm_user: 'Firm Member',
}

const LIVE = ['active', 'trialing', 'past_due']
const FALLBACK: Record<string, string> = { basic_state: 'Basic', premium_state: 'Premium' }

export type PlanLabels = Partial<Record<'basic_state' | 'premium_state', string>>

/** null = not loaded yet (no badge rather than a wrong one). */
export function profileBadge(user: unknown, rows: unknown, planLabels?: PlanLabels | null): string | null {
  const type = user && typeof user === 'object' ? (user as { account_type?: unknown }).account_type : undefined
  if (typeof type === 'string' && ROLE_BADGES[type]) return ROLE_BADGES[type]
  if (rows == null) return null
  // Free account (owner 12/17): /me free_account is a live plan of its tier
  // (the app reads the same tier from its synthetic row).
  const freeTier = user && typeof user === 'object' ? (user as { free_account?: unknown }).free_account : undefined
  const freeRow = freeTier === 'basic_state' || freeTier === 'premium_state' ? [{ subscription_type: freeTier, status: 'active' }] : []
  const live = [...(Array.isArray(rows) ? rows : []), ...freeRow].filter(
    (s) => s && typeof s === 'object' && LIVE.includes((s as { status?: unknown }).status as string),
  ) as { subscription_type?: unknown }[]
  const tier = live.some((s) => s.subscription_type === 'premium_state') ? 'premium_state'
    : live.some((s) => s.subscription_type === 'basic_state') ? 'basic_state' : null
  if (!tier) return 'No plan'
  return planLabels?.[tier] || FALLBACK[tier]
}
