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
  /** Users the bill charges for (owner 12/16: at least 2); null = older server. */
  billedUsers: number | null
  /** The server billed the minimum, not the users on the team. */
  minimumApplied: boolean
  /** Fewest users a per-user firm is billed for (server minimum_users, 2); null = old plan / older server. */
  minUsers: number | null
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
  /** Credits / pending prorations on the next bill (round three 12/16):
   *  next_bill_amount = total + balance_adjustment. null = none. */
  balanceAdjustment: number | null
  /** The lower bill from a later renewal, with its own lines and total. */
  reducedBill: BillBlock | null
  /** An old-plan firm told of its new price, before the renewal that moves
   *  it (server price_change): `lines`/`total` above stay what it pays
   *  today; this is the bill from `date`. null = no change coming. */
  priceChange: (BillBlock & { todayTotal: number | null }) | null
  /** What ONE more user costs now and after the price change (server
   *  price_change add_user_price_*); null outside the window. */
  addUserOffer: AddUserOffer | null
  /** The most users the firm may have now (server pricing.max_users): 10 on
   *  the old plan, null = no limit (per-user firms), undefined = older
   *  server (the page falls back to the Team answer's max_total_users). */
  maxUsers: number | null | undefined
  /** In the price-change window: the limit until `on` and after it (null = none). */
  maxUsersChange: { now: number | null; after: number | null; date: string | null } | null
  // add_user_free_seat / add_user_charge_now are no longer read: the
  // add-user dialog asks GET /api/firms/add-user-quote (lib/addUserQuote).
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

/** One bill: its lines, subtotal, discount and total (server _bill_block). */
export interface BillBlock {
  date: string | null
  lines: FirmBillLine[]
  subtotal: number | null
  discount: { label: string; amount: number } | null
  total: number | null
}

function readLines(v: unknown): FirmBillLine[] {
  return Array.isArray(v)
    ? v.flatMap((l) => {
      if (!l || typeof l !== 'object') return []
      const o = l as Record<string, unknown>
      const amount = num(o.amount)
      if (amount == null) return []
      return [{ label: str(o.label) || 'Users', quantity: num(o.quantity) ?? 1, unitPrice: num(o.unit_price) ?? amount, amount }]
    })
    : []
}

function readDiscount(d: unknown): { label: string; amount: number } | null {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null
  const amount = num((d as Record<string, unknown>).amount)
  if (amount == null || amount === 0) return null
  return { label: str((d as Record<string, unknown>).label) || 'Discount', amount: Math.abs(amount) }
}

export function readBillBlock(raw: unknown): BillBlock | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const p = raw as Record<string, unknown>
  const total = num(p.total)
  if (total == null) return null
  return { date: str(p.date), lines: readLines(p.lines), subtotal: num(p.subtotal), discount: readDiscount(p.discount), total }
}

const cents = (n: number) => Math.round(n * 100)

/** The server's price_change {on, today_total, new_total, new_lines,
 *  new_subtotal, new_discount} as a dated bill block; null when absent. */
export function readPriceChange(raw: unknown): (BillBlock & { todayTotal: number | null }) | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const p = raw as Record<string, unknown>
  const total = num(p.new_total)
  if (total == null) return null
  return {
    date: str(p.on), lines: readLines(p.new_lines), subtotal: num(p.new_subtotal),
    discount: readDiscount(p.new_discount), total, todayTotal: num(p.today_total),
  }
}

function readMaxUsersChange(raw: unknown): { now: number | null; after: number | null; date: string | null } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const p = raw as Record<string, unknown>
  if (!('max_users_now' in p) && !('max_users_after' in p)) return null
  return { now: num(p.max_users_now), after: num(p.max_users_after), date: str(p.on) }
}

/** The user limit that applies now: the server's max_users (null = none);
 *  an older server's Team max_total_users only when pricing says nothing. */
export function userCap(bill: Pick<FirmBill, 'perUser' | 'maxUsers'> | null, legacyMaxTotal: number | null): number | null {
  if (bill?.perUser) return null
  if (bill && bill.maxUsers !== undefined) return bill.maxUsers
  return legacyMaxTotal
}

/** "Up to 10 users total" / "Up to 10 users until January 10, 2027, then
 *  no limit" / null (no limit: say nothing). */
export function userCapText(bill: Pick<FirmBill, 'perUser' | 'maxUsers' | 'maxUsersChange'> | null, legacyMaxTotal: number | null, formatDate: DateFmt): string | null {
  const cap = userCap(bill, legacyMaxTotal)
  if (cap == null) return null
  const ch = bill?.maxUsersChange
  if (ch && ch.after == null) {
    const d = formatDate(ch.date)
    return d ? `Up to ${ch.now ?? cap} users until ${d}, then no limit` : `Up to ${ch.now ?? cap} users until your next renewal, then no limit`
  }
  return `Up to ${cap} users total`
}

/** One more user in the price-change window (owner 12/16): the server's
 *  figures and labels (with cents), now and after `date`. */
export interface AddUserOffer { date: string | null; now: number; nowLabel: string; after: number; afterLabel: string }

/** Reads add_user_price_now/_after (+ _label) and `on` from a Team
 *  pricing.price_change or the add-user quote's price_change. */
export function readAddUserOffer(raw: unknown): AddUserOffer | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const p = raw as Record<string, unknown>
  const now = num(p.add_user_price_now), after = num(p.add_user_price_after)
  const nowLabel = str(p.add_user_price_now_label), afterLabel = str(p.add_user_price_after_label)
  if (now == null || after == null || !nowLabel || !afterLabel) return null
  return { date: str(p.on), now, nowLabel, after, afterLabel }
}

/** "$9.99/mo until January 10, 2027, then $30.00/mo"; one price when it
 *  does not change; "No extra charge" for $0.00. Words only, no math. */
export function addUserOfferText(o: AddUserOffer | null, formatDate: DateFmt): string | null {
  if (!o) return null
  const free = (n: number) => cents(n) === 0
  if (cents(o.now) === cents(o.after)) return free(o.now) ? 'No extra charge' : o.nowLabel
  const d = formatDate(o.date)
  const first = free(o.now) ? 'No extra charge' : o.nowLabel
  const then = free(o.after) ? 'no extra charge' : o.afterLabel
  return d ? `${first} until ${d}, then ${then}` : `${first} now, then ${then} from your next renewal`
}

/** Do the lines add up to the total shown (lines − discount = total, and
 *  the subtotal when sent)? The page shows lines only when they do. */
export function billAddsUp(b: { lines: FirmBillLine[]; subtotal: number | null; discount: { amount: number } | null; total: number | null }): boolean {
  if (!b.lines.length || b.total == null) return false
  const sum = b.lines.reduce((t, l) => t + cents(l.amount), 0)
  if (b.lines.some((l) => cents(l.quantity * l.unitPrice) !== cents(l.amount))) return false
  if (b.subtotal != null && cents(b.subtotal) !== sum) return false
  return sum - cents(b.discount?.amount ?? 0) === cents(b.total)
}

/** Normalise the server block; null when there is no block at all. */
export function readFirmBill(raw: unknown): FirmBill | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const p = raw as Record<string, unknown>
  const lines = readLines(p.lines)
  return {
    perUser: p.per_user === true,
    cycle: p.cycle === 'monthly' ? 'monthly' : 'annual',
    users: num(p.users) ?? 0,
    paidSeats: num(p.paid_seats) ?? 0,
    billedUsers: num(p.billed_users),
    minimumApplied: p.minimum_applied === true,
    minUsers: p.per_user === true ? (num(p.minimum_users) ?? num(p.min_users)) : null,
    lines,
    subtotal: num(p.subtotal),
    discount: readDiscount(p.discount),
    total: num(p.total),
    nextBillDate: str(p.next_bill_date),
    nextBillAmount: num(p.next_bill_amount),
    legacyPricing: p.legacy_pricing === true,
    newPriceFrom: str(p.new_price_from),
    newPriceTotal: num(p.new_price_total),
    balanceAdjustment: (() => { const a = num(p.balance_adjustment); return a && cents(a) !== 0 ? a : null })(),
    reducedBill: readBillBlock(p.reduced_bill),
    priceChange: readPriceChange(p.price_change),
    addUserOffer: readAddUserOffer(p.price_change),
    // Per-user firms are never capped (owner 12/16), whatever an older server says.
    maxUsers: p.per_user === true ? null : ('max_users' in p ? num(p.max_users) : undefined),
    maxUsersChange: readMaxUsersChange(p.price_change),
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

/** The plan card's count line, from the server's numbers only:
 *  "1 user · 2-user minimum" / "1 user · 5 paid". */
export function teamCountText(bill: Pick<FirmBill, 'perUser' | 'users' | 'paidSeats' | 'billedUsers' | 'minimumApplied'>): string {
  const who = `${bill.users} ${bill.users === 1 ? 'user' : 'users'}`
  if (bill.minimumApplied && bill.billedUsers != null) return `${who} · ${bill.billedUsers}-user minimum`
  // Per-user firms have no paid-but-unfilled users (owner 12/16): never "· N paid".
  if (bill.perUser) return who
  return `${who} · ${bill.paidSeats} paid`
}

export interface BillRow { label: string; amount: string; kind: 'subtotal' | 'discount' | 'total' | 'adjustment' | 'next' }

/** Rows under the line items: Subtotal → Discount → Total when the server
 *  sent a discount, else just Total (exactly as older servers render). */
export function billSummaryRows(bill: Pick<FirmBill, 'discount' | 'subtotal' | 'total'> & Partial<Pick<FirmBill, 'balanceAdjustment' | 'nextBillAmount'>>): BillRow[] {
  const rows: BillRow[] = []
  if (bill.discount) {
    const subtotal = bill.subtotal ?? (bill.total != null ? Math.round((bill.total + bill.discount.amount) * 100) / 100 : null)
    rows.push({ label: 'Subtotal', amount: moneyOrDash(subtotal), kind: 'subtotal' })
    rows.push({ label: bill.discount.label, amount: `−${moneyOrDash(bill.discount.amount)}`, kind: 'discount' })
  }
  rows.push({ label: 'Total', amount: moneyOrDash(bill.total), kind: 'total' })
  // Credits / pending prorations: their own line, so Total + this = the
  // next bill shown (both one-off figures, no "/cycle").
  if (bill.balanceAdjustment != null && bill.nextBillAmount != null) {
    const a = bill.balanceAdjustment
    rows.push({ label: a < 0 ? 'Credits on your account' : 'Adjustments on your next bill', amount: `${a < 0 ? '−' : '+'}${moneyOrDash(Math.abs(a))}`, kind: 'adjustment' })
    rows.push({ label: 'Next bill', amount: moneyOrDash(bill.nextBillAmount), kind: 'next' })
  }
  return rows
}

export function moneyOrDash(n: number | null | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—'
  // Bills always show cents (same as money(n, { cents: true }); libs stay import-free).
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` // num-ok: bill amount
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

/** Removing one user leaves the team at or under the 2-user minimum, so the
 *  bill does not change (counts from the server; no money worked out here). */
export function removalKeepsMinimum(bill: FirmBill | null): bill is FirmBill & { minUsers: number } {
  return !!bill && bill.perUser && bill.minUsers != null && bill.users - 1 < bill.minUsers
}

/** trialCancelled: the free trial is cancelled and still on, so no bill ever comes (12/28). */
export interface RemovalContext { trialing?: boolean; trialCancelled?: boolean }
const CANCELLED_TRIAL_NOTE = 'Your plan is cancelled, so nothing will be charged.'

/** The note in the Remove pop-up; null = say nothing about the bill. */
export function removalNote(bill: FirmBill | null, formatDate: DateFmt, ctx: RemovalContext = {}): string | null {
  if (!bill) return null
  if (ctx.trialCancelled) return CANCELLED_TRIAL_NOTE
  const date = formatDate(bill.nextBillDate)
  const unit = bill.cycle === 'monthly' ? 'mo' : 'yr'
  // In the 30 days free nothing has been paid, so nothing can be refunded.
  const trial = ctx.trialing
    ? `Nothing has been charged yet: you are in your 30 days free.${date ? ` Your first bill is on ${date}.` : ''}`
    : null
  if (removalKeepsMinimum(bill)) {
    const stays = `Your bill stays at the ${bill.minUsers}-user minimum${bill.total != null ? `: ${moneyOrDash(bill.total)}/${unit}` : ''}.`
    return trial ? `${stays} ${trial}` : stays
  }
  if (!removalLowersBill(bill)) return 'Your bill stays the same: your plan already includes up to 3 users.'
  if (trial) return date ? `${trial.replace(/\.$/, '')}, and it will only include the users left.` : `${trial} Your first bill will only include the users left.`
  return date
    ? `Your bill goes down at your next renewal on ${date}. Nothing is refunded for the time already paid.`
    : 'Your bill goes down at your next renewal. Nothing is refunded for the time already paid.'
}

/** The message after a removal, from the server's DELETE answer. */
export function removedMessage(billDropsOn: unknown, formatDate: DateFmt, nextBill?: unknown,
  ctx: RemovalContext & { keptMinimum?: number | null } = {}): string {
  if (ctx.trialCancelled) return `Team member removed. ${CANCELLED_TRIAL_NOTE}`
  const d = typeof billDropsOn === 'string' ? formatDate(billDropsOn) : null
  // The removal response's next_bill {amount, date} (round two 12/16): the
  // server's own figure for the next bill after this removal.
  const nb = nextBill && typeof nextBill === 'object' ? nextBill as Record<string, unknown> : null
  const amt = nb ? num(nb.amount) : null
  const when = nb && typeof nb.date === 'string' ? formatDate(nb.date) : null
  const billOn = amt != null ? ` ${moneyOrDash(amt)}${when ? ` on ${when}` : ''}` : ''
  if (ctx.keptMinimum) {
    // At or under the 2-user minimum the bill does not go down.
    const first = ctx.trialing ? ' Nothing has been charged yet.' : ''
    return `Team member removed. Your bill stays at the ${ctx.keptMinimum}-user minimum.${first}${billOn ? ` ${ctx.trialing ? 'Your first bill' : 'Your next bill'}:${billOn}.` : ''}`
  }
  if (ctx.trialing) {
    return `Team member removed. Nothing has been charged yet.${billOn ? ` Your first bill:${billOn}.` : ''}`
  }
  const base = d ? `Team member removed. Your bill goes down on ${d}, at your next renewal.` : 'Team member removed successfully.'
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
  // With a reduced_bill block the later bill is shown as its own block.
  if (bill.reducedBill) return first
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
