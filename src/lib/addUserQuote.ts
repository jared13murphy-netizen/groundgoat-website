// The add-user dialog's price (round two 12/16): GET /api/firms/add-user-quote
// when the dialog opens (backend firm_routes.add_user_quote +
// firm_pricing.add_user_quote_blocking). Every figure is the server's (Stripe's
// own preview, discount included); the page computes no money. The invite
// sends quote_ts back so the charge equals the figure shown, to the cent.
// The server honours a quote for 30 minutes (firm_pricing.QUOTE_VALID_S) and
// otherwise charges at "now" without saying so, so the page re-quotes an
// older quote before the admin confirms. Import-free for node tests.

export interface AddUserQuote {
  quoteTs: number | null
  freeSeat: boolean
  /** Charged today; null = Stripe could not say (the subscription is not live). */
  chargeNow: number | null
  perUserPrice: number | null
  perUserPriceAfterDiscount: number | null
  discount: string | null
  cycle: 'monthly' | 'annual'
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export function readAddUserQuote(raw: unknown): AddUserQuote | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const q = raw as Record<string, unknown>
  if (!('charge_now' in q) && !('free_seat' in q)) return null
  const ts = num(q.quote_ts)
  return {
    quoteTs: ts != null ? Math.trunc(ts) : null,
    freeSeat: q.free_seat === true,
    chargeNow: num(q.charge_now),
    perUserPrice: num(q.per_user_price),
    perUserPriceAfterDiscount: num(q.per_user_price_after_discount),
    discount: typeof q.discount === 'string' && q.discount.trim() ? q.discount : null,
    cycle: q.cycle === 'monthly' ? 'monthly' : 'annual',
  }
}

/** Server honours 30 min; re-quote after 25 so a slow confirm never lands
 *  on a different second than the one shown. Measured on this device's
 *  clock from when the quote arrived (not the server's quote_ts). */
export const QUOTE_REFRESH_MS = 25 * 60 * 1000
export function quoteIsStale(receivedAtMs: number, nowMs: number): boolean {
  const age = nowMs - receivedAtMs
  return !(age >= 0 && age < QUOTE_REFRESH_MS)
}

/** The invite body's extra field, exactly as the backend's FirmInvite reads it. */
export function quoteInviteField(q: AddUserQuote | null): { quote_ts?: number } {
  return q && q.quoteTs != null ? { quote_ts: q.quoteTs } : {}
}

/** Did the invite answer say the quote no longer holds? (The backend does
 *  not send this today; a 409 naming the quote is treated as such.) */
export function quoteRejected(status: number, body: unknown): boolean {
  if (status !== 409 || !body || typeof body !== 'object') return false
  const b = body as Record<string, unknown>
  const text = `${typeof b.code === 'string' ? b.code : ''} ${typeof b.detail === 'string' ? b.detail : ''}`.toLowerCase()
  return text.includes('quote')
}

const money = (n: number): string =>
  `$${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`

/** "$32/mo after your 20% off discount ($40/mo list price)" / "$40/mo" / null. */
export function quoteUserPrice(q: AddUserQuote): string | null {
  const unit = q.cycle === 'monthly' ? 'mo' : 'yr'
  const net = q.perUserPriceAfterDiscount ?? (q.discount ? null : q.perUserPrice)
  if (net == null) return null
  if (q.discount && q.perUserPrice != null && Math.abs(q.perUserPrice - net) > 0.004) {
    return `${money(net)}/${unit} after your ${q.discount} discount (${money(q.perUserPrice)}/${unit} list price)`
  }
  return `${money(net)}/${unit}`
}

export interface QuoteText { pays: boolean; canAdd: boolean; headline: string; detail: string }

export function quoteText(q: AddUserQuote, opts: { nextBillDate?: string | null; trialRunning?: boolean }): QuoteText {
  if (q.freeSeat) {
    return { pays: false, canAdd: true, headline: 'No charge', detail: 'You already pay for an open seat, so adding this user costs nothing.' }
  }
  if (q.chargeNow == null) {
    return { pays: false, canAdd: false, headline: 'Users cannot be added right now', detail: 'Your firm’s subscription is not active. Update your payment method in Manage Billing, then try again.' }
  }
  const price = quoteUserPrice(q)
  const adds = price ? `This adds one user at ${price}.` : 'This adds one user.'
  if (q.chargeNow <= 0) {
    const trial = opts.trialRunning && opts.nextBillDate ? ` Your 30 days free run until ${opts.nextBillDate}.` : ''
    return { pays: false, canAdd: true, headline: 'Nothing is charged today', detail: `${adds}${trial}` }
  }
  return {
    pays: true,
    canAdd: true,
    headline: `Charged today: ${money(q.chargeNow)}`,
    detail: `${adds} Today's charge covers the days left${opts.nextBillDate ? ` until ${opts.nextBillDate}` : ' in this billing period'}.`,
  }
}
