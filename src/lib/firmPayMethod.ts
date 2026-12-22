// How a management firm pays its plan (backend firm_bank, owner 12/21):
// GET /api/firms/payment-method -> { method, last4, bank_accepted, bank_waiting_for_deposits }.
// Read defensively: any missing field reads as "not known", never throws.

export type FirmPayMethod = {
  method: 'card' | 'bank' | null
  last4: string | null
  bankWaiting: boolean
}

export function readPayMethod(raw: unknown): FirmPayMethod | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const method = r.method === 'card' || r.method === 'bank' ? r.method : null
  const last4 = typeof r.last4 === 'string' && /^\d{2,4}$/.test(r.last4) ? r.last4 : null
  return { method, last4, bankWaiting: r.bank_waiting_for_deposits === true }
}

export function payMethodText(pm: FirmPayMethod | null): string {
  if (!pm || !pm.method) return 'Your firm pays by card.'
  const tail = pm.last4 ? ` ending ${pm.last4}` : ''
  return pm.method === 'bank'
    ? `Your firm pays from its bank account${tail}.`
    : `Your firm pays by card${tail}.`
}

export const BANK_WAITING_TEXT =
  'Your bank account is waiting for two small test deposits from Stripe (1–2 business days). ' +
  'Stripe emails you a link to confirm them. Until then your card keeps paying.'

// The button offered: switch to the other way of paying.
export function switchTarget(pm: FirmPayMethod | null): 'bank' | 'card' {
  return pm?.method === 'bank' ? 'card' : 'bank'
}

export function switchLabel(pm: FirmPayMethod | null): string {
  return switchTarget(pm) === 'bank' ? 'Pay by bank account' : 'Pay by card instead'
}

// Back from Stripe's page (?payment_method=done|cancelled).
export function returnMessage(param: string | null | undefined): string | null {
  if (param === 'done') return 'Saved. It can take a minute to show here.'
  if (param === 'cancelled') return 'Nothing was changed.'
  return null
}
