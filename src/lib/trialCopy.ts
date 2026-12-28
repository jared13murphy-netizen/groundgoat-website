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
// Someone who cancelled during the trial and still has free days: the server
// (GET /api/subscriptions/trial-resume) says so with the sentence to show and
// the date Stripe is given at checkout. The page never works it out itself.

export interface TrialResume {
  /** checkout: a new checkout is $0 today. resume: the cancelled trial is
   *  still on (Resume Subscription). null: no free days left. */
  how: 'checkout' | 'resume' | null
  text: string | null
  trial_end: string | null
  /** false: the server could not tell right now, so no amount is promised. */
  known: boolean
}

export const TRIAL_RESUME_UNKNOWN: TrialResume = { how: null, text: null, trial_end: null, known: false }
export const TRIAL_RESUME_NONE: TrialResume = { how: null, text: null, trial_end: null, known: true }

/** The server's answer; anything unreadable (older server, error) = unknown. */
export function readTrialResume(v: unknown): TrialResume {
  const r = v && typeof v === 'object' ? (v as Record<string, unknown>) : null
  if (!r || r.known !== true) return TRIAL_RESUME_UNKNOWN
  if ((r.how === 'checkout' || r.how === 'resume') && typeof r.text === 'string' && r.text) {
    return { how: r.how, text: r.text, trial_end: typeof r.trial_end === 'string' ? r.trial_end : null, known: true }
  }
  return TRIAL_RESUME_NONE
}

export async function fetchTrialResume(apiUrl: string, token: string): Promise<TrialResume> {
  try {
    const r = await fetch(`${apiUrl}/api/subscriptions/trial-resume`, { headers: { Authorization: `Bearer ${token}` } })
    return r.ok ? readTrialResume(await r.json()) : TRIAL_RESUME_UNKNOWN
  } catch {
    return TRIAL_RESUME_UNKNOWN
  }
}

/** The page said $0 today, but the checkout just made would charge today (the
 *  last free days ran out while the page was open, or they could not be read
 *  just then): do not open it. */
export function promiseBroken(shown: TrialResume | null, checkout: { trial_days?: unknown }): boolean {
  return shown?.how === 'checkout' && checkout.trial_days === 0
}
export const CHARGED_TODAY_TEXT = 'This checkout would charge you today, so it was not opened. Nothing was charged.'
export const PROMISE_BROKEN_TEXT = `${CHARGED_TODAY_TEXT} The amount is shown below.`

/** Upgrading a plan that is set to end turns it back on (owner 12/27). The
 *  server's sentence (upgrade-preview turns_back_on_text) has the amounts;
 *  until it is here, no price is guessed. Same words in the app. */
export function turnsBackOnText(fromServer: unknown, trialDay: string | null): string {
  if (typeof fromServer === 'string' && fromServer) return fromServer
  return trialDay ? `Upgrading turns your plan back on: $0 today, billed on ${trialDay}.` : 'Upgrading turns your plan back on.'
}

/** A preview made in the free trial, looked at after the trial ended. */
export function trialPreviewOver(trialEnd: unknown, nowMs: number): boolean {
  const t = typeof trialEnd === 'string' ? Date.parse(trialEnd) : NaN
  return Number.isFinite(t) && t <= nowMs
}

/** The same sentences as the server's (trial_guard.continues_text /
 *  runs_until_text), for a page that already has the plan's end date. */
export const continuesText = (day: string) =>
  `Your free trial continues: $0 today. Your first charge is on ${day}. Cancel anytime.`
export const runsUntilText = (day: string) => `Your free trial runs until ${day}. You won't be charged.`

/** `amount` = what is charged (e.g. "$59.99/mo" or "$799.99"). */
export function trialCopy(eligible: TrialEligible, amount: string, trialDays = 30, resume: TrialResume = TRIAL_RESUME_NONE): TrialCopy {
  if (eligible === false && resume.how && resume.text) {
    return {
      badge: 'Free trial continues',
      cardNote: resume.text,
      priceLabel: 'After your free trial',
      button: 'Continue My Free Trial',
      chargeNotice: null,
      assurance: resume.text,
    }
  }
  if (eligible === false && !resume.known) {
    const next = 'The next page shows exactly what you pay today, before you pay.'
    return { badge: 'Subscribe', cardNote: next, priceLabel: 'Price', button: 'Continue to Checkout', chargeNotice: null, assurance: next }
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
