// Free-trial wording on the pages a person pays from (sign-up plan and
// confirm steps). One free trial per PERSON (owner 12/24): the server says
// whether this person still gets the 30 days free, on the answers the page
// already has: /api/auth/me `trial_eligible` (signed in) and the sign-up
// code check /api/auth/verify-code `trial_eligible` (the email is known
// before the plan step). false -> charged today: say so plainly, with the
// amount, before the Stripe hand-off. Missing (older server, the anonymous
// first screen) -> today's wording. A firm sign-up with a promo code that
// gives trial days keeps the trial wording: those days are honoured as before.
// Import-free so node can run its test directly.

export type TrialEligible = boolean | null

/** /api/auth/me `trial_eligible` -> true / false / null (unknown). */
export function readTrialEligible(me: unknown): TrialEligible {
  if (!me || typeof me !== 'object') return null
  const v = (me as Record<string, unknown>).trial_eligible
  return typeof v === 'boolean' ? v : null
}

export interface TrialCopy {
  /** Small badge on a plan card. */
  badge: string
  /** Line under a plan card. */
  cardNote: string
  /** Label beside the price in a summary. */
  priceLabel: string
  /** The final button. */
  button: string
  /** Plain sentence shown above the button when charged today; else null. */
  chargeNotice: string | null
  /** Line right below the button while the trial applies (owner 12/19); else null. */
  assurance: string | null
}

/** The sign-up page's answer: /me when signed in, else the code check.
 *  A valid trial-days promo on a firm sign-up: unknown (today's wording). */
export function signupTrialEligible(i: {
  me: unknown
  verify: unknown
  plan: string
  promo?: { valid?: boolean; discount_type?: string } | null
}): TrialEligible {
  if (i.plan === 'firm' && i.promo?.valid && i.promo.discount_type === 'trial_days') return null
  const fromMe = readTrialEligible(i.me)
  return fromMe !== null ? fromMe : readTrialEligible(i.verify)
}

// ── Coming back with free days left (owner 12/27) ───────────────────────
// The server (GET /api/subscriptions/trial-resume) gives the sentence with the
// date Stripe is given at checkout. The page never works it out itself.

export interface TrialResume {
  /** checkout: a new checkout is $0 today. resume: the cancelled trial is
   *  still on (Resume Subscription). null: charged today. */
  how: 'checkout' | 'resume' | null
  text: string | null
  /** A plan is on now (sent only when true). */
  has_plan?: boolean
}

export async function fetchTrialResume(apiUrl: string, token: string): Promise<TrialResume | null> {
  try {
    const r = await fetch(`${apiUrl}/api/subscriptions/trial-resume`, { headers: { Authorization: `Bearer ${token}` } })
    return r.ok ? await r.json() : null
  } catch {
    return null
  }
}

/** The page said $0 today, but the checkout just made would charge today
 *  (the last free days ran out while the page was open): do not open it. */
export function promiseBroken(shown: TrialResume | null, checkout: { trial_days?: unknown }): boolean {
  return shown?.how === 'checkout' && checkout.trial_days === 0
}
export const PROMISE_BROKEN_TEXT = 'Your free trial has now ended, so subscribing is charged today.'

/** The same sentences as the server's (trial_guard.continues_text /
 *  runs_until_text), for a page that already has the plan's end date. */
export const continuesText = (day: string) =>
  `Your free trial continues: $0 today. Your first charge is on ${day}. Cancel anytime.`
export const runsUntilText = (day: string) => `Your free trial runs until ${day}. You won't be charged.`

// ── The pages that sell a plan (/, /basic, /premium, /management-firm) ──

// These pages arrive with the signed-out words. With a sign-in token in the
// browser every trial / charge piece ([data-trial-line], hidden in globals.css)
// keeps its space but shows nothing until the plan answer is in (12/28). The
// script runs in <head>, before the first paint; no token: it does nothing.
export const TRIAL_WAIT_ATTR = 'data-trial-wait'
export const TRIAL_WAIT_SCRIPT =
  `try{if(localStorage.getItem('auth_token'))document.documentElement.setAttribute('${TRIAL_WAIT_ATTR}','')}catch(e){}`

/** What such a page knows about a signed-in visitor. 'checking': not
 *  answered yet (the pieces are hidden). 'plan on': has access through a plan now. null: signed out,
 *  or no plan and still has the free trial. */
export type PlanPageVisitor = 'checking' | 'plan on' | { resume: TrialResume | null } | null

/** Does this person have access through any plan now: their own, as a firm's
 *  admin, or on a firm's seat? From /api/auth/me, and trial-resume `has_plan`
 *  (a cancelled firm's paid time shows only there). A free Basic account
 *  (Ground Goat set it up) is not a plan on: it can still buy a paid one. */
export function hasPlanOn(me: unknown, resume: TrialResume | null = null): boolean {
  if (resume?.has_plan) return true
  if (!me || typeof me !== 'object') return false
  const m = me as Record<string, unknown>
  return (m.nationwide_plan === true && m.free_account !== 'basic_state') || m.firm_billing_status === 'active' || m.firm_billing_status === 'trialing'
}

/** The words in place of "30 Days Free"; null = the page as it is. A visitor
 *  with a plan on (or whose answer never came) is told neither "free" nor "charged
 *  today". A firm never continues a personal trial. */
export function planPageCopy(v: PlanPageVisitor, isFirm: boolean): { badge: string; note: string | null } | null {
  if (v === null || v === 'checking') return null
  if (v === 'plan on') return { badge: 'Cancel anytime', note: null }
  const c = trialCopy(false, '', undefined, isFirm ? null : v.resume)
  return { badge: c.badge, note: c.cardNote }
}

/** `amount` = what is charged (e.g. "$59.99/mo" or "$799.99"). */
export function trialCopy(eligible: TrialEligible, amount: string, trialDays = 30, resume: TrialResume | null = null): TrialCopy {
  if (eligible === false && resume?.how === 'checkout' && resume.text) {
    return {
      badge: 'Free trial continues',
      cardNote: resume.text,
      priceLabel: 'After your free trial',
      button: 'Continue My Free Trial',
      chargeNotice: null,
      assurance: resume.text,
    }
  }
  if (eligible === false) {
    return {
      badge: 'Charged today',
      cardNote: 'Your free trial was already used, so you\u2019ll be charged when you subscribe.',
      priceLabel: 'Charged today',
      button: `Pay ${amount} now`,
      chargeNotice: `Your free trial was already used \u2014 you\u2019ll be charged ${amount} today.`,
      assurance: null,
    }
  }
  return {
    badge: `${trialDays} Days Free`,
    cardNote: `Start with a ${trialDays}-day free trial`,
    priceLabel: `After ${trialDays} days free`,
    button: `Start My ${trialDays} Days Free`,
    chargeNotice: null,
    assurance: `$0 today. Nothing is charged for ${trialDays} days. Cancel anytime.`,
  }
}
