// /signup?plan=&step= from links (website, app, emails). Accepts the plain
// names (basic, premium, firm, management_firm) as aliases of the stored
// values; anything unknown -> null, and sign-up shows the plan picker.
// Never lets a URL value index a price table unchecked (sandbox crash:
// /signup?plan=<unknown> read `.monthly` of undefined).
// Import-free so node can test it directly.

export type SignupPlan = 'basic_state' | 'premium_state' | 'firm'

const ALIASES: Record<string, SignupPlan> = {
  basic_state: 'basic_state', basic: 'basic_state',
  premium_state: 'premium_state', premium: 'premium_state',
  firm: 'firm', management_firm: 'firm', managementfirm: 'firm',
}

export function signupPlanParam(raw: unknown): SignupPlan | null {
  if (typeof raw !== 'string') return null
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, '_')
  return Object.prototype.hasOwnProperty.call(ALIASES, key) ? ALIASES[key] : null
}

/** Starting step: 1-5 only; a later step needs a known plan, else the
 *  plan picker (step 2). */
export function signupStartStep(rawStep: unknown, plan: SignupPlan | null, _rawPlan?: unknown): number {
  const n = typeof rawStep === 'string' ? Number.parseInt(rawStep, 10) : NaN
  let step = Number.isFinite(n) ? Math.min(5, Math.max(1, n)) : 1
  if (step > 2 && !plan) step = 2
  return step
}
