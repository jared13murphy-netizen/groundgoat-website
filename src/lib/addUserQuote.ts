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
  /** "percent" lowers each user's price; "amount" comes off each bill once
   *  (bill_discount, e.g. "$50 off each bill"). null = older server / none. */
  discountKind: 'percent' | 'amount' | null
  billDiscount: string | null
  cycle: 'monthly' | 'annual'
  /** The quote's price_change {on, add_user_price_now/_after + labels};
   *  read with firmTeamBill.readAddUserOffer. null = none. */
  priceChange: unknown
  /** The quote's max_users: 10 on the old plan, null = no limit, undefined = not sent. */
  maxUsers: number | null | undefined
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export function readAddUserQuote(raw: unknown): AddUserQuote | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const q = raw as Record<string, unknown>
  if (!('charge_now' in q) && !('free_seat' in q) && !('minimum_applied' in q)) return null
  const ts = num(q.quote_ts)
  return {
    quoteTs: ts != null ? Math.trunc(ts) : null,
    // minimum_applied: the team is under the 2-user minimum, so the next user is already paid for.
    freeSeat: q.free_seat === true || q.minimum_applied === true,
    chargeNow: num(q.charge_now),
    perUserPrice: num(q.per_user_price),
    perUserPriceAfterDiscount: num(q.per_user_price_after_discount),
    discount: typeof q.discount === 'string' && q.discount.trim() ? q.discount : null,
    discountKind: q.discount_kind === 'percent' || q.discount_kind === 'amount' ? q.discount_kind : null,
    billDiscount: typeof q.bill_discount === 'string' && q.bill_discount.trim() ? q.bill_discount : null,
    cycle: q.cycle === 'monthly' ? 'monthly' : 'annual',
    priceChange: q.price_change ?? null,
    maxUsers: 'max_users' in q ? num(q.max_users) : undefined,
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

/** The invite's 409 {code: "quote_changed", detail, quote} answer: the
 *  fresh quote from the body (null when the server could not read one). */
export function quoteFromRejection(body: unknown): AddUserQuote | null {
  if (!body || typeof body !== 'object') return null
  return readAddUserQuote((body as Record<string, unknown>).quote)
}

// Quotes always show cents (same as money(n, { cents: true }) in planSwitch).
const money = (n: number): string =>
  `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` // num-ok: bill amount

/** "$32/mo after your 20% off discount ($40/mo list price)" / "$40/mo" / null. */
export function quoteUserPrice(q: AddUserQuote): string | null {
  const unit = q.cycle === 'monthly' ? 'mo' : 'yr'
  // Amount-off coupon: the user's price is the list price; the coupon comes
  // off each bill once, as the server words it.
  if (q.discountKind === 'amount') {
    if (q.perUserPrice == null) return null
    return `${money(q.perUserPrice)}/${unit}${q.billDiscount ? ` (${q.billDiscount})` : ''}`
  }
  const net = q.perUserPriceAfterDiscount ?? (q.discount ? null : q.perUserPrice)
  if (net == null) return null
  if (q.discount && q.perUserPrice != null && Math.abs(q.perUserPrice - net) > 0.004) {
    return `${money(net)}/${unit} after your ${q.discount} discount (${money(q.perUserPrice)}/${unit} list price)`
  }
  return `${money(net)}/${unit}`
}

export interface QuoteText { pays: boolean; canAdd: boolean; headline: string; detail: string }

/** Adding users while the firm's cancelled free trial is still on (12/28). */
export const cancelledTrialUsersText = (day: string | null): string =>
  `Your plan is cancelled${day ? ` and ends on ${day}` : ''}. New users have access ${day ? 'until then' : 'until it ends'} and nothing is charged.`

export function quoteText(q: AddUserQuote, opts: { nextBillDate?: string | null; trialRunning?: boolean; trialCancelled?: boolean; cancelledTrialEnd?: string | null }): QuoteText {
  if (q.freeSeat) {
    // Includes the 2nd user of a 1-user firm: the 2-user minimum already pays for them.
    return { pays: false, canAdd: true, headline: '$0.00 more', detail: 'Your plan already pays for this user, so adding them costs nothing. Your bill stays the same.' }
  }
  if (q.chargeNow == null) {
    return { pays: false, canAdd: false, headline: 'Users cannot be added right now', detail: 'Your firm’s subscription is not active. Update your payment method in Manage Billing to add users.' }
  }
  if (opts.trialCancelled && q.chargeNow <= 0) {
    return { pays: false, canAdd: true, headline: 'Nothing is charged', detail: cancelledTrialUsersText(opts.cancelledTrialEnd ?? null) }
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
