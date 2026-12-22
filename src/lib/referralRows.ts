// The words on a "people you referred" row (owner 12/22: referrals must show
// people on a FREE TRIAL, not only paid subscribers). The server decides where
// each person stands (referral_program.referral_standing) and sends the words;
// the website and the app only print them, so they can never disagree.
// Older servers send no label: fall back to the plain status.

export type ReferralCounts = { paid: number; on_trial: number; signed_up: number }

export function referralLabel(u: { label?: string | null; status?: string | null }): string {
  return u.label || (u.status || '').replace(/_/g, ' ')
}

// "2 paying · 3 on a free trial · 1 signed up, not subscribed" (zero parts left out).
// Paid and free-trial people are always separate numbers.
export function referralCountsLine(c?: ReferralCounts | null): string {
  if (!c) return ''
  const parts: string[] = []
  parts.push(`${c.paid} paying`)
  parts.push(`${c.on_trial} on a free trial`)
  if (c.signed_up > 0) parts.push(`${c.signed_up} signed up, not subscribed`)
  return parts.join(' · ')
}
