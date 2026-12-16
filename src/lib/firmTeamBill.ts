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
  /** The lower bill after a removal starts one renewal later when the
   *  renewal recount already ran (sixth review 12/16). */
  reducedBillAmount: number | null
  reducedBillDate: string | null
  // add_user_free_seat / add_user_charge_now are no longer read: the
  // add-user dialog asks GET /api/firms/add-user-quote (lib/addUserQuote).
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
    reducedBillAmount: num(p.reduced_bill_amount),
    reducedBillDate: str(p.reduced_bill_date),
  }
}

/** Show the line-by-line bill only when the server read a real total. */
export function showsBill(bill: FirmBill | null): bill is FirmBill & { total: number } {
  return !!bill && bill.total != null
}

/** Invite-and-pay (the invite adds the seat) only when the server says the
 *  invite can: a free open seat, or a quoted charge. Else today's flow. */
export function usesInviteAndPay(bill: FirmBill | null): boolean {
  // Per-user firms buy the seat with the invite; an old-plan firm invites
  // straight in only into a seat it already pays for (else "Add users").
  return !!bill && (bill.perUser || bill.users < bill.paidSeats)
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


/** One bill line: "Users 1–3: 3 × $40/mo". A colon, never a second pair
 *  of brackets (the server's legacy label is "Base plan (up to 3 users)"). */
export function billLineText(line: { label: string; quantity: number; unitPrice: number | null }, cycleUnit: string): string {
  return `${line.label}: ${line.quantity} × ${moneyOrDash(line.unitPrice)}/${cycleUnit}`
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
export function removedMessage(billDropsOn: unknown, formatDate: DateFmt, nextBill?: unknown): string {
  const d = typeof billDropsOn === 'string' ? formatDate(billDropsOn) : null
  const base = d ? `Team member removed. Your bill goes down on ${d}, at your next renewal.` : 'Team member removed successfully.'
  // The removal response's next_bill {amount, date} (round two 12/16): the
  // server's own figure for the next bill after this removal.
  const nb = nextBill && typeof nextBill === 'object' ? nextBill as Record<string, unknown> : null
  const amt = nb ? num(nb.amount) : null
  const when = nb && typeof nb.date === 'string' ? formatDate(nb.date) : null
  if (amt == null) return base
  const lower = nb ? num(nb.lower_amount) : null
  const lowerFrom = nb && typeof nb.lower_from === 'string' ? formatDate(nb.lower_from) : null
  const tail = lower != null && lowerFrom ? `; ${moneyOrDash(lower)} from ${lowerFrom}` : ''
  return `${base} Your next bill: ${moneyOrDash(amt)}${when ? ` on ${when}` : ''}${tail}.`
}

/** "Next bill $X on D1; $Y from D2" (the second part only when the server
 *  says the lower amount starts at a later renewal). */
export function nextBillText(bill: FirmBill | null, formatDate: DateFmt): string | null {
  if (!bill) return null
  const d1 = formatDate(bill.nextBillDate)
  if (!d1) return null
  const first = bill.nextBillAmount != null ? `Next bill ${moneyOrDash(bill.nextBillAmount)} on ${d1}` : `Next bill on ${d1}`
  const d2 = formatDate(bill.reducedBillDate)
  return bill.reducedBillAmount != null && d2 ? `${first}; ${moneyOrDash(bill.reducedBillAmount)} from ${d2}` : first
}

export interface SeatPaymentNotice { id: string; message: string; at: string | null }

/** GET /api/firms/team `seat_payment_notices` (newest first), null-safe. */
export function readSeatNotices(raw: unknown): SeatPaymentNotice[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((n) => {
    if (!n || typeof n !== 'object') return []
    const o = n as Record<string, unknown>
    const id = str(o.id)
    const message = str(o.message)
    return id && message ? [{ id, message, at: str(o.at) }] : []
  })
}

// ── After an invite (POST /api/firms/team/invite) ────────────────────────
/** The member chip: never signed in -> invitation state; else none. */
export function memberStatusChip(
  m: { has_signed_in?: boolean; invite_expires_at?: string | null },
  now: Date = new Date(),
): string | null {
  if (m.has_signed_in !== false) return null
  return m.invite_expires_at && new Date(m.invite_expires_at) < now ? 'Invitation expired' : 'Has not signed up yet'
}

/** What to say after the invite answered OK. The person is always added at
 *  once; a bank debit still on its way (`payment_processing`) is
 *  "processing", never "was charged". */
export function inviteResultMessage(firstName: string, body: unknown): string {
  const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  const charged = typeof b.charged_now === 'number' && Number.isFinite(b.charged_now) ? b.charged_now : null
  if (b.payment_processing === true) {
    return charged != null && charged > 0
      ? `Added ${firstName}. Your bank payment of ${moneyOrDash(charged)} is processing.`
      : `Added ${firstName}. Your bank payment is processing.`
  }
  if (charged == null) return `Successfully added ${firstName} to your team!`
  return charged > 0
    ? `Added ${firstName}. ${moneyOrDash(charged)} was charged to your card today.`
    : `Added ${firstName}. Nothing was charged today.`
}
