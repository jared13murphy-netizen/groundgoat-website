// The Team page's reading of the server's firm bill (GET /api/firms/team
// `pricing`, built by the backend's firm_pricing.team_pricing). The server
// ALWAYS sends the block, switch OFF too; any figure in it may be null
// (no Stripe subscription, or Stripe unreachable: `lines: []`, `total: null`).
// Import-free so node can run its tests directly.

export interface FirmBillLine { label: string; quantity: number; unitPrice: number; amount: number }

export interface FirmBill {
  perUser: boolean
  cycle: 'monthly' | 'annual'
  users: number
  paidSeats: number
  lines: FirmBillLine[]
  /** Before any discount; null on older servers (no Subtotal row then). */
  subtotal: number | null
  /** Stripe discount on the plan; null = none (or an older server). */
  discount: { label: string; amount: number } | null
  /** What Stripe bills at renewal, NET of the discount.
   *  null = the server could not read the bill: show today's plan card. */
  total: number | null
  nextBillDate: string | null
  nextBillAmount: number | null
  legacyPricing: boolean
  newPriceFrom: string | null
  newPriceTotal: number | null
  /** Adding one user now fills a seat already paid for. */
  addUserFreeSeat: boolean
  /** What the invite charges today; null = the invite cannot buy a seat
   *  (switch OFF / Stripe unreachable): use today's "Add users" flow. */
  addUserChargeNow: number | null
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

/** Normalise the server block; null when there is no block at all. */
export function readFirmBill(raw: unknown): FirmBill | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const p = raw as Record<string, unknown>
  const lines: FirmBillLine[] = Array.isArray(p.lines)
    ? p.lines.flatMap((l) => {
      if (!l || typeof l !== 'object') return []
      const o = l as Record<string, unknown>
      const amount = num(o.amount)
      if (amount == null) return []
      return [{ label: str(o.label) || 'Users', quantity: num(o.quantity) ?? 1, unitPrice: num(o.unit_price) ?? amount, amount }]
    })
    : []
  return {
    perUser: p.per_user === true,
    cycle: p.cycle === 'monthly' ? 'monthly' : 'annual',
    users: num(p.users) ?? 0,
    paidSeats: num(p.paid_seats) ?? 0,
    lines,
    subtotal: num(p.subtotal),
    discount: (() => {
      const d = p.discount
      if (!d || typeof d !== 'object' || Array.isArray(d)) return null
      const amount = num((d as Record<string, unknown>).amount)
      if (amount == null || amount === 0) return null
      return { label: str((d as Record<string, unknown>).label) || 'Discount', amount: Math.abs(amount) }
    })(),
    total: num(p.total),
    nextBillDate: str(p.next_bill_date),
    nextBillAmount: num(p.next_bill_amount),
    legacyPricing: p.legacy_pricing === true,
    newPriceFrom: str(p.new_price_from),
    newPriceTotal: num(p.new_price_total),
    addUserFreeSeat: p.add_user_free_seat === true,
    addUserChargeNow: num(p.add_user_charge_now),
  }
}

/** Show the line-by-line bill only when the server read a real total. */
export function showsBill(bill: FirmBill | null): bill is FirmBill & { total: number } {
  return !!bill && bill.total != null
}

/** Invite-and-pay (the invite adds the seat) only when the server says the
 *  invite can: a free open seat, or a quoted charge. Else today's flow. */
export function usesInviteAndPay(bill: FirmBill | null): boolean {
  return !!bill && (bill.addUserFreeSeat || bill.addUserChargeNow != null)
}

export interface BillRow { label: string; amount: string; kind: 'subtotal' | 'discount' | 'total' }

/** Rows under the line items: Subtotal → Discount → Total when the server
 *  sent a discount, else just Total (exactly as older servers render). */
export function billSummaryRows(bill: FirmBill): BillRow[] {
  const rows: BillRow[] = []
  if (bill.discount) {
    const subtotal = bill.subtotal ?? (bill.total != null ? Math.round((bill.total + bill.discount.amount) * 100) / 100 : null)
    rows.push({ label: 'Subtotal', amount: moneyOrDash(subtotal), kind: 'subtotal' })
    rows.push({ label: bill.discount.label, amount: `−${moneyOrDash(bill.discount.amount)}`, kind: 'discount' })
  }
  rows.push({ label: 'Total', amount: moneyOrDash(bill.total), kind: 'total' })
  return rows
}

export function moneyOrDash(n: number | null | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—'
  return `$${Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** Date formatter (pages pass lib/billDate's billDate, the site's one date
 *  helper; kept as a parameter so this file stays import-free). */
export type DateFmt = (d: unknown) => string | null


export interface InviteCharge { pays: boolean; headline: string; detail: string }

/** What adding one user does, said before the button is pressed. Server
 *  figures only; null when the invite-and-pay flow does not apply. */
export function inviteChargeText(bill: FirmBill | null, opts: { seatPrice: number | null; seatPriceLabel: string; trialEnd: string | null; now?: Date; formatDate: DateFmt }): InviteCharge | null {
  if (!bill || !usesInviteAndPay(bill)) return null
  if (bill.addUserFreeSeat) {
    return { pays: false, headline: 'No charge', detail: 'You already pay for an open seat, so adding this user costs nothing.' }
  }
  const charge = bill.addUserChargeNow as number
  const unit = bill.cycle === 'monthly' ? 'mo' : 'yr'
  const price = opts.seatPrice != null ? `${moneyOrDash(opts.seatPrice)}/${unit}` : opts.seatPriceLabel
  // No "new total" here: the server's total is net of any discount, so
  // adding the list seat price to it would be wrong. Only the exact charge
  // and the server's own figures are shown.
  const now = opts.now ?? new Date()
  // During the free days the next bill is the trial end: one day for both.
  const trialDate = opts.trialEnd && new Date(opts.trialEnd) > now ? (opts.formatDate(bill.nextBillDate) || opts.formatDate(opts.trialEnd)) : null
  if (charge <= 0) {
    return {
      pays: false,
      headline: 'Nothing is charged today',
      detail: `This adds one user at ${price}.${trialDate ? ` Your 30 days free run until ${trialDate}.` : ''}`,
    }
  }
  const nextDate = opts.formatDate(bill.nextBillDate)
  return {
    pays: true,
    headline: `Charged today: ${moneyOrDash(charge)}`,
    detail: `This adds one user at ${price}. Today's charge covers the days left${nextDate ? ` until ${nextDate}` : ' in this billing period'}.`,
  }
}

/** Will removing a user lower the bill? Same rule as the server's remove
 *  (per-user plan, moving to per-user at this renewal, or more than the 3
 *  users the old base covers). `users` counts the admin. */
export function removalLowersBill(bill: FirmBill | null): boolean {
  if (!bill) return false
  const movesNow = bill.legacyPricing && !!bill.newPriceFrom && !!bill.nextBillDate && bill.newPriceFrom <= bill.nextBillDate
  return bill.perUser || movesNow || bill.users > 3
}

/** The note in the Remove pop-up; null = say nothing about the bill. */
export function removalNote(bill: FirmBill | null, formatDate: DateFmt): string | null {
  if (!bill) return null
  if (!removalLowersBill(bill)) return 'Your bill stays the same: your plan already includes up to 3 users.'
  const date = formatDate(bill.nextBillDate)
  return date
    ? `Your bill goes down at your next renewal on ${date}. Nothing is refunded for the time already paid.`
    : 'Your bill goes down at your next renewal. Nothing is refunded for the time already paid.'
}

/** The message after a removal, from the server's DELETE answer. */
export function removedMessage(billDropsOn: unknown, formatDate: DateFmt): string {
  const d = typeof billDropsOn === 'string' ? formatDate(billDropsOn) : null
  return d ? `Team member removed. Your bill goes down on ${d}, at your next renewal.` : 'Team member removed successfully'
}

// ── Invite status (server: "added" | "pending_payment"; missing = added) ──
// pending_payment: a bank debit is still processing; the user is not added
// until it clears.
export type InviteStatus = 'added' | 'pending_payment'
export function inviteStatus(v: unknown): InviteStatus {
  return v === 'pending_payment' ? 'pending_payment' : 'added'
}

/** The chip on a member's row; null = no chip. */
export function memberStatusChip(
  m: { invite_status?: unknown; has_signed_in?: boolean; invite_expires_at?: string | null },
  now: Date = new Date(),
): string | null {
  if (inviteStatus(m.invite_status) === 'pending_payment') return 'Waiting for payment to clear'
  if (m.has_signed_in !== false) return null
  return m.invite_expires_at && new Date(m.invite_expires_at) < now ? 'Invitation expired' : 'Has not signed up yet'
}

/** What to say after the invite answered OK. Never "nothing was charged"
 *  while a bank payment is still processing. */
export function inviteResultMessage(firstName: string, body: unknown): string {
  const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  const charged = typeof b.charged_now === 'number' && Number.isFinite(b.charged_now) ? b.charged_now : null
  if (inviteStatus(b.invite_status) === 'pending_payment') {
    // The bank payment being processed for this invite (charged_now is 0
    // while it clears). 0 / missing with a pending_invite_id = the same
    // person invited again: the waiting invite is the answer, no new charge.
    const pending = typeof b.charge_pending === 'number' && Number.isFinite(b.charge_pending) ? b.charge_pending : null
    if (pending === 0 || (pending == null && b.pending_invite_id && !(charged && charged > 0))) {
      return `${firstName} is already waiting for payment to clear and will be added when it does. Nothing more was charged.`
    }
    const amount = pending != null && pending > 0 ? pending : charged != null && charged > 0 ? charged : null
    return `${firstName} will be added when your bank payment${amount != null ? ` of ${moneyOrDash(amount)}` : ''} clears. This can take a few business days.`
  }
  if (charged == null) return `Successfully added ${firstName} to your team!`
  return charged > 0
    ? `Added ${firstName}. ${moneyOrDash(charged)} was charged to your card today.`
    : `Added ${firstName}. Nothing was charged today.`
}

// ── Pending and failed invites (GET /api/firms/team) ──────────────────────
export interface InviteRow { id: string; email: string; name: string; message: string | null; date: string | null }

function inviteRows(list: unknown, dateKey: string, withMessage: boolean): InviteRow[] {
  if (!Array.isArray(list)) return []
  return list.flatMap((r, i) => {
    if (!r || typeof r !== 'object') return []
    const o = r as Record<string, unknown>
    const email = str(o.email)
    if (!email) return []
    const name = [str(o.first_name), str(o.last_name)].filter(Boolean).join(' ')
    return [{
      id: str(o.id) || `${email}-${i}`,
      email,
      name,
      message: withMessage ? str(o.message) : null,
      date: str(o[dateKey]),
    }]
  })
}

/** Invites waiting for their bank payment (server `pending_invites`,
 *  including ones it is still completing). Older servers: []. */
export function readPendingInvites(team: unknown): InviteRow[] {
  return team && typeof team === 'object' ? inviteRows((team as Record<string, unknown>).pending_invites, 'created_at', false) : []
}

/** Paid for but could not be added (server `failed_invites`). Older: []. */
export function readFailedInvites(team: unknown): InviteRow[] {
  return team && typeof team === 'object' ? inviteRows((team as Record<string, unknown>).failed_invites, 'resolved_at', true) : []
}

/** "Could not add name@x — <server message>" (plain, one line). */
export function failedInviteLine(row: InviteRow): string {
  return row.message ? `Could not add ${row.email} — ${row.message}` : `Could not add ${row.email}.`
}
