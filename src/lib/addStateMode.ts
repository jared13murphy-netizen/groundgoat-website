/**
 * How this account adds a state on the website (owner 12/1, ruling 10: "No
 * one should ever contact us to subscribe."). Rows are GET
 * /api/subscriptions/areas `areas`; payment_platform is the server's
 * premium_upgrade.row_billing ('stripe' | 'apple' | null = set up by Ground
 * Goat, nothing billed).
 *
 *   add_to_card_plan  a card plan exists: the confirm-and-charge Add a State
 *                     (POST /api/subscriptions/add-state) adds it in place.
 *   new_card_plan     a plan Ground Goat set up, or an Apple plan whose
 *                     renewal is already off: ONE card plan for every state
 *                     plus the new one (POST /api/subscriptions/checkout); the
 *                     server retires the old rows when it is paid — the same
 *                     takeover a granted Basic user's Premium upgrade uses.
 *   apple_app         an Apple plan that still renews: only Apple can change
 *                     it (the app on an iPhone, or turn the renewal off at
 *                     Apple first — the Subscription page shows the steps).
 *   none              no live plan.
 *   included          the plan already covers every U.S. state (the server's
 *                     nationwide switch is ON, CONTRACT §1): there is no state
 *                     to add, and old Add a State links only say so.
 */
export type AreaLike = {
  state: string
  status: string
  subscription_type: string
  payment_platform?: string | null
  cancelled_at?: string | null
}

export type AddStateMode = 'add_to_card_plan' | 'new_card_plan' | 'apple_app' | 'none' | 'included'

const LIVE = ['active', 'trialing']
const STATE_PLANS = ['basic_state', 'premium_state', 'state']

export function addStateMode(areas: AreaLike[] | null | undefined, nationwide = false): AddStateMode {
  const live = (areas || []).filter((a) => a && LIVE.includes(a.status))
  if (!live.length) return 'none'
  if (nationwide) return 'included'
  if (live.some((a) => a.payment_platform === 'stripe')) return 'add_to_card_plan'
  if (live.some((a) => a.payment_platform === 'apple' && !a.cancelled_at)) return 'apple_app'
  // Legacy county rows are not state plans: keep the old in-place path.
  if (!live.every((a) => STATE_PLANS.includes(a.subscription_type))) return 'add_to_card_plan'
  return 'new_card_plan'
}

/** The plan a new card plan is bought on: the account's own tier, never lower. */
export function newPlanTier(areas: AreaLike[] | null | undefined): 'basic_state' | 'premium_state' {
  return (areas || []).some((a) => a && LIVE.concat('past_due').includes(a.status) && a.subscription_type === 'premium_state')
    ? 'premium_state' : 'basic_state'
}

/** Every state the new card plan must cover: the plan's states + the new one (abbreviations). */
export function newPlanStates(areas: AreaLike[] | null | undefined, addAbbr: string): string[] {
  const out: string[] = []
  for (const a of areas || []) {
    if (!a || !LIVE.concat('past_due').includes(a.status) || !STATE_PLANS.includes(a.subscription_type)) continue
    const s = (a.state || '').toUpperCase()
    if (s && !out.includes(s)) out.push(s)
  }
  const add = (addAbbr || '').toUpperCase()
  if (add && !out.includes(add)) out.push(add)
  return out
}

/** A row billed on a card plan (Stripe). Manage Billing (Stripe's page) and
 *  Remove only work for these: on a plan Ground Goat set up (no Stripe or
 *  Apple id) they ended in "No Stripe subscription found" / an App Store
 *  message (sandbox 12/1), so they are not shown for it. */
export function isCardBilled(a: AreaLike | null | undefined): boolean {
  return !!a && a.payment_platform === 'stripe'
}

/** Show Manage Billing: some live row is on a card plan. */
export function showsManageBilling(areas: AreaLike[] | null | undefined): boolean {
  return (areas || []).some((a) => a && LIVE.concat('past_due').includes(a.status) && isCardBilled(a))
}

/** Every live row was set up by Ground Goat (nothing billed). */
export function isGrantedOnly(areas: AreaLike[] | null | undefined): boolean {
  const live = (areas || []).filter((a) => a && LIVE.concat('past_due').includes(a.status))
  return live.length > 0 && live.every((a) => !a.payment_platform)
}

/** What an old Add a State link (/account/subscription?addState=1 or
 *  ?add=<State>, from the app or the retired /upgrade page) says when the
 *  plan already covers every state. */
export const NATIONWIDE_INCLUDED_MESSAGE = 'Your plan already includes every U.S. state. There is nothing to add.'

/** What the Add a State confirm step does with a refused
 *  POST /api/subscriptions/add-state. The server answers a plan with no card
 *  plan behind it with 409 {detail, code}: code 'new_card_plan' = switch this
 *  modal to the one-card-plan-for-every-state checkout (the person sees its
 *  price before paying). Code 'nationwide_included' (switch ON, CONTRACT
 *  §2.6) = the plan already has every state: close the modal and reload the
 *  plan. Never shows a raw code. */
export function addStateRefusal(data: unknown, fallback = 'Could not add the state. Nothing was charged.'):
  { message: string; switchToNewPlan: boolean; nationwideIncluded: boolean } {
  const d = (data || {}) as { detail?: unknown; code?: unknown }
  const code = typeof d.code === 'string' ? d.code : null
  let message = typeof d.detail === 'string' ? d.detail : fallback
  // An older server answered the bare code.
  if (/^[a-z]+(_[a-z]+)+$/.test(message)) {
    message = message === 'no_existing_subscription'
      ? "There is no card plan on this account to add the state to. Choose a plan to get started."
      : message === 'nationwide_included' ? NATIONWIDE_INCLUDED_MESSAGE : fallback
  }
  return { message, switchToNewPlan: code === 'new_card_plan', nationwideIncluded: code === 'nationwide_included' }
}
