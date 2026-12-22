// "Your last payment did not go through" (round two 12/16). Reads whatever
// the server sends, null-safe: /me firm_billing_status + firm_payment_failed,
// or the Team page's subscription_status + payment_failed. Import-free.

const BAD = new Set(['past_due', 'unpaid', 'inactive'])

export function firmPaymentProblem(status: unknown, paymentFailed?: unknown): boolean {
  if (paymentFailed === true) return true
  return typeof status === 'string' && BAD.has(status.trim().toLowerCase())
}

/** From a /me body (null-safe). Only firm members get these fields. */
export function firmPaymentProblemFromMe(me: unknown): boolean {
  if (!me || typeof me !== 'object') return false
  const m = me as Record<string, unknown>
  return firmPaymentProblem(m.firm_billing_status, m.firm_payment_failed)
}

export function firmPaymentText(isAdmin: boolean): string {
  return isAdmin
    ? 'Your last payment did not go through. Update your payment method to keep your team’s access.'
    : 'Your firm’s last payment did not go through. Ask your firm admin to update the payment method.'
}
