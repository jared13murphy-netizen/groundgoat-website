// Website sign-in decisions (12/20 audit W2, W5). Import-free so node can
// test it directly; the page computes `noPlan` with lib/upgradeLanding's
// hasNoPlan (active / trialing / past_due count as a plan; cancelled and
// expired do not) and lib/freeAccount.

/** What the sign-in button's failure says. `status` = the HTTP answer,
 *  null = the request never got an answer (no network, blocked, timed out). */
export function signinErrorText(status: number | null): string {
  if (status === null) return "We couldn't reach Ground Goat from this device."
  if (status === 429) return 'Too many tries. Sign-in opens again in a minute.'
  if (status === 403) return 'This account is turned off. Email info@groundgoat.com and we will help.'
  if (status >= 500) return "Something went wrong on our side. Email info@groundgoat.com and we'll get you in."
  return 'Incorrect email or password'
}

/** The password was right, but this browser refuses to keep the session. */
export const SIGNIN_NOT_KEPT = "Your browser is blocking saved data, so we can't keep you signed in. Turn off private browsing or allow cookies for groundgoat.com."

/** Sign-up, back from a reload with no password to sign in with. */
export const EMAIL_HAS_ACCOUNT = 'This email already has an account.'

/** "Reset password" when our server answered something other than OK. */
export function forgotPasswordErrorText(status: number): string {
  // Backend /api/auth/forgot-password: limiter 5/minute per address.
  if (status === 429) return 'Too many tries. Password reset opens again in a minute.'
  if (status === 422 || status === 400) return 'Please enter a valid email address.'
  return "Something went wrong on our side. Email info@groundgoat.com and we'll get you in."
}

/** Signed in, and the profile or plan check has not answered yet: the page
 *  keeps asking by itself. */
export const SIGNIN_STILL_LOADING = "You're signed in. Your account is still loading and will open on its own."

const STAFF_OR_FIRM = ['groundgoat_admin', 'groundgoat_sales', 'firm_admin', 'firm_user']

export interface SigninLandingInput {
  accountType: string | null | undefined
  /** Premium individual (website map), lib/stateAccess isAllowedForExplore. */
  allowedForExplore: boolean
  /** ?redirect= after lib/safeRedirect ('' when none or unsafe). */
  redirect: string
  /** lib/stateAccess tutorialsRedirect(redirect). */
  tutorialsDest: string | null
  /** Individuals only: the plan check answered (false = could not be read). */
  plansKnown: boolean
  /** Individuals only: no live plan and no free account. */
  noPlan: boolean
  /** Individuals with no live plan: they had a plan before (any row in
   *  GET /api/subscriptions — cancelled, ended, or ended for non-payment). */
  hadPlan?: boolean
}

export type SigninLanding = { go: string; toPlanStep?: boolean } | { retry: true }

// Pages that themselves send a person with no plan to the plan step.
const PLAN_FLOW = /^\/(upgrade|signup)(\/|\?|$)/

/** Where a person goes after signing in. Every same-site ?redirect= is
 *  honored (it has already passed lib/safeRedirect), except that a person
 *  with no plan always reaches the plan step, and the website map (/access)
 *  only for people who have it. */
export function signinLanding(i: SigninLandingInput): SigninLanding {
  if (i.tutorialsDest) return { go: i.tutorialsDest }
  const r = i.redirect || ''
  if (STAFF_OR_FIRM.includes(i.accountType || '') || i.allowedForExplore) {
    return { go: r || '/access' }
  }
  if (!i.plansKnown) return { retry: true }
  if (i.noPlan) {
    if (r && PLAN_FLOW.test(r)) return { go: r }
    // Owner 12/27: someone whose plan ended goes to the Manage Subscription
    // page (it offers the way back); only a person who never had one gets
    // the plan step.
    if (i.hadPlan) return { go: '/account/subscription' }
    return { go: '/signup?step=2', toPlanStep: true }
  }
  if (r && !/^\/access(\/|\?|$)/.test(r)) return { go: r }
  return { go: '/account' }
}

/** The plan step's Back button: back to the account form only for someone
 *  filling it in now. A signed-in person (no email typed on this page) has
 *  no account form to go back to; it fails with "already registered". */
export function planStepBack(hasSession: boolean, typedEmail: string | null | undefined): 'account_form' | 'hidden' {
  return hasSession && !(typedEmail || '').trim() ? 'hidden' : 'account_form'
}

/** What a "who am I" answer (GET /api/auth/me) means for a page that needs a
 *  signed-in person (12/23). Only our server saying so makes someone signed
 *  out; no answer at all (null: blocked, dropped, offline) or a server-side
 *  failure is NOT "not signed in / not a customer": the page keeps waiting
 *  and asks again by itself. */
export function whoAmIOutcome(status: number | null): 'ok' | 'signed_out' | 'ask_again' {
  if (status === null) return 'ask_again'
  if (status >= 200 && status < 300) return 'ok'
  if (status === 401 || status === 403) return 'signed_out'
  return 'ask_again'
}

/** Waits between asks: quick at first, then every 15 s (= keepTrying's). */
export function whoAmIWaitMs(attempt: number): number {
  return Math.min(15000, 2000 * Math.pow(2, Math.max(0, attempt)))
}
