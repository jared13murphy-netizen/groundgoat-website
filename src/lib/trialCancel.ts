// Owner 11/29: cancelling during the 30-day free trial ends access at once
// (nothing was paid, so there is no paid time to finish). A man cancelled on
// Stripe's billing page, which told him he kept access to the trial's last
// day, and was angry. Every cancel screen says this first. The wording matches
// the backend's stripe_service.TRIAL_CANCEL_NOTICE.

export const TRIAL_CANCEL_NOTICE =
  'You are in your 30-day free trial. If you cancel during the free trial, ' +
  'your access ends right away, not at the end of the 30 days. ' +
  'You have not been charged and you will not be.'

// Matches the backend's stripe_service.MSG_CANCELLED_UNPAID.
export const UNPAID_CANCEL_NOTICE =
  "This is your only state. Your last payment didn't go through, so cancelling " +
  'ends your access now and you will not be charged.'

/** What the cancel confirmation says before the last state is removed. */
export function cancelWarning(status: string | null | undefined, paidThrough: string | null): string {
  if (status === 'trialing') return TRIAL_CANCEL_NOTICE
  // 12/21: an unpaid plan ends at once on cancel and the unpaid bill is
  // dropped (backend cancel_guard). Say so instead of promising paid time.
  if (status === 'past_due' || status === 'unpaid') return UNPAID_CANCEL_NOTICE
  if (paidThrough) {
    return `This is your only state. Removing it cancels your subscription. You keep access until ${paidThrough} and will not be charged again.`
  }
  return 'This is your only state. Removing it cancels your subscription. You keep access until the end of the time you have paid for.'
}

/** True when the billing page must be preceded by the trial warning. */
export function needsTrialWarning(serverOnTrial: unknown, hasTrialingSub: boolean): boolean {
  return serverOnTrial === true || hasTrialingSub
}
