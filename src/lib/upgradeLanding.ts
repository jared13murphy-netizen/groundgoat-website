// Where /upgrade sends a signed-in person when every plan covers every state.
// 12/20: since the nationwide switch (12/17) the Android app's subscribe button
// (which opens /upgrade) landed a person with NO plan on the Subscription page
// ("No Active Subscription"), one more screen with no price and no free-trial
// words. A person with no plan goes straight to the plan step instead.
// Import-free so node can run its test directly.

const LIVE = ['active', 'trialing', 'past_due']

/** True when the areas answer shows no plan of any kind (and no free account). */
export function hasNoPlan(areasAnswer: unknown): boolean {
  if (!areasAnswer || typeof areasAnswer !== 'object') return false
  const a = areasAnswer as Record<string, unknown>
  if (a.free_account) return false
  if (!Array.isArray(a.areas)) return false
  return !a.areas.some(s => s && LIVE.includes(String((s as Record<string, unknown>).status)))
}

/** `subscriptionPage` = today's landing for people who already have a plan. */
export function upgradeLanding(areasAnswer: unknown, subscriptionPage: string): string {
  return hasNoPlan(areasAnswer) ? '/signup?step=2' : subscriptionPage
}

export interface UpgradeRouteInput {
  /** A session token is stored in this browser. */
  signedIn: boolean
  /** The areas answer has come back (or failed for good). */
  areasKnown: boolean
  /** The areas answer (null when it could not be read). */
  areas: unknown
  /** usePlanSwitch: ready / known / nationwide. */
  switchReady: boolean
  switchKnown: boolean
  nationwide: boolean
  /** This page with its query string, for the sign-in redirect back. */
  selfPath: string
  /** Today's landing for a person who already has a plan. */
  subscriptionPage: string
}

/** Where /upgrade sends this person (12/20). 'wait' = not known yet,
 *  'stay' = show the old per-state page.
 *  - Signed out: /signin with a redirect back (a person sent here by the app
 *    already HAS an account; the account form fails with "already
 *    registered"). Sign-in forwards a person with no plan to the plan step.
 *  - No plan: the plan step, whatever the plan switch says or whether it
 *    could be read at all (a fresh phone that cannot read the price list
 *    used to get the old "Unlock This Area" state picker).
 *  - A plan: the Subscription page, unless the server really said the
 *    switch is OFF (only then the old per-state page). A switch that could
 *    not be read is never treated as OFF. */
export function upgradeRoute(i: UpgradeRouteInput): string | 'wait' | 'stay' {
  if (!i.signedIn) return `/signin?redirect=${encodeURIComponent(i.selfPath || '/upgrade')}`
  if (!i.areasKnown) return 'wait'
  if (hasNoPlan(i.areas)) return '/signup?step=2'
  if (!i.switchReady) return 'wait'
  if (i.switchKnown && !i.nationwide) return 'stay'
  return upgradeLanding(i.areas, i.subscriptionPage)
}
