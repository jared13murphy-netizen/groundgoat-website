// Owner 12/27: a card customer who cancels during the free trial keeps access
// until the trial ends and is never charged. Every cancel screen says so
// first. The wording matches the backend's stripe_service.trial_portal_notice.
// (A firm's trial still ends at once: the server sends that notice itself.)

export const trialCancelNotice = (day: string | null) =>
  day
    ? `Your free trial runs until ${day}. If you cancel, you keep access until then and you won't be charged.`
    : "You are in your free trial. If you cancel, you keep access until the trial ends and you won't be charged."

// Matches the backend's stripe_service.MSG_CANCELLED_UNPAID.
export const UNPAID_CANCEL_NOTICE =
  "This is your only state. Your last payment didn't go through, so cancelling " +
  'ends your access now and you will not be charged.'

/** What the cancel confirmation says before the last state is removed. */
export function cancelWarning(status: string | null | undefined, paidThrough: string | null): string {
  if (status === 'trialing') return trialCancelNotice(paidThrough)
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
