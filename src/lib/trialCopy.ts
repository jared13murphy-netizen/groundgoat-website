// Free-trial wording on the pages a signed-in person pays from (sign-up
// plan and confirm steps). The server says whether this person still gets
// the 30 days free: /api/auth/me `trial_eligible`. (A firm sign-up is always
// a new firm, which the server always gives the trial, so it keeps the
// trial wording; a firm's own trial_eligible is on GET /api/firms/team.)
// false -> the card is charged today: say so plainly, with
// the amount. Missing (older server / not signed in) -> today's wording.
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

/** `amount` = what is charged (e.g. "$59.99/mo" or "$799.99"). */
export function trialCopy(eligible: TrialEligible, amount: string, trialDays = 30): TrialCopy {
  if (eligible === false) {
    return {
      badge: 'Charged today',
      cardNote: 'You have already used your free trial, so your card is charged when you subscribe.',
      priceLabel: 'Charged today',
      button: `Pay ${amount} now`,
      chargeNotice: `You have already used your free trial. Your card is charged ${amount} today.`,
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
