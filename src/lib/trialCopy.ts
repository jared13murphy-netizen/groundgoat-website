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

/** `amount` = what is charged (e.g. "$59.99/mo" or "$799.99"). */
export function trialCopy(eligible: TrialEligible, amount: string, trialDays = 30): TrialCopy {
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
