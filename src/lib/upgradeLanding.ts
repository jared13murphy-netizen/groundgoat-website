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
