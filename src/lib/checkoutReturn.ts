// After-checkout check on /account?subscription=success (12/20 sandbox
// walk-through). The page used to poll the plan list 5 times, 2 seconds
// apart, whenever ?subscription=success was in the address — so a page
// opened without a real payment sat on "Loading..." for about 9 seconds and
// then said "Your payment went through". Now it asks Stripe (through our
// checkout-result endpoint) first, and waits for the plan only when Stripe
// says the checkout really finished. Import-free so node can test it.

export type CheckoutFacts = { status?: unknown; payment_status?: unknown } | null

/** Stripe says this checkout finished (paid, or a $0 trial started). */
export function checkoutFinished(facts: CheckoutFacts): boolean {
  return !!facts && facts.status === 'complete'
}

/** How many times to read the plan list. Only a checkout Stripe calls
 *  finished is worth waiting for (the webhook can trail the redirect). */
export const FINISHED_POLLS = 8
export const POLL_GAP_MS = 1500
export function planPolls(subscriptionSuccess: boolean, facts: CheckoutFacts): number {
  return subscriptionSuccess && checkoutFinished(facts) ? FINISHED_POLLS : 1
}

export type AppReturnView = 'confirming' | 'ready' | 'setting_up' | 'not_completed'

/** What the "back to the app" card shows. "You're all set" only with a
 *  live (active/trialing) plan on the account. */
export function appReturnView(confirming: boolean, hasPlan: boolean | null, facts: CheckoutFacts): AppReturnView {
  if (confirming || hasPlan === null) return 'confirming'
  if (hasPlan) return 'ready'
  return checkoutFinished(facts) ? 'setting_up' : 'not_completed'
}

export interface ConfirmPlanDeps {
  /** Resolves to the areas answer, or null when the read failed. */
  readAreas: () => Promise<unknown | null>
  hasPlan: (areas: unknown) => boolean
  wait: (ms: number) => Promise<void>
}

/** Read the plan list `polls` times at most, stopping at the first live plan. */
export async function confirmPlan(polls: number, deps: ConfirmPlanDeps): Promise<{ areas: unknown | null; hasPlan: boolean }> {
  let areas: unknown | null = null
  for (let i = 0; i < Math.max(1, polls); i++) {
    if (i > 0) await deps.wait(POLL_GAP_MS)
    const got = await deps.readAreas()
    if (got !== null) {
      areas = got
      if (deps.hasPlan(got)) return { areas, hasPlan: true }
    }
  }
  return { areas, hasPlan: false }
}
