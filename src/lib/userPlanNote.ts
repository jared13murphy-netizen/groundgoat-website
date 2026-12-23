// Admin user details: the small note under a plan row's "Where" cell
// (e.g. "previously: IL, IA, MO" after a plan moved to every state).
// Server: row `note` (string) and plan `previously_states` (string[]); both
// optional — older servers send neither and nothing is shown.
// Import-free so node can run its test directly.

export function planRowNote(
  row: { note?: unknown } | null | undefined,
  plan: { previously_states?: unknown } | null | undefined,
  rowIndex: number,
): string | null {
  const note = row && typeof row.note === 'string' ? row.note.trim() : ''
  if (note) return note
  // No row note: the plan-level list, shown once (first row).
  if (rowIndex !== 0) return null
  const prev = plan && Array.isArray(plan.previously_states)
    ? plan.previously_states.filter((s): s is string => typeof s === 'string' && s.trim() !== '').map((s) => s.trim())
    : []
  return prev.length ? `previously: ${prev.join(', ')}` : null
}

// The "Where" cell of a plan row. A firm plan and (switch ON) a live Basic /
// Premium plan cover every state; the state on a Basic / Premium row is only
// the home state picked at sign-up, so it is never printed as the plan's
// place. `nationwide` is the server's plan.nationwide (same rule as the app).
export function planRowWhere(
  row: { plan?: string | null; state?: string | null; county?: string | null } | null | undefined,
  nationwide: boolean | null | undefined,
): string {
  if (!row) return '—'
  if (row.plan === 'firm') return 'All states'
  if (nationwide === true && (row.plan === 'basic_state' || row.plan === 'premium_state')) return 'All states'
  return row.county ? `${row.county} County, ${row.state}` : row.state || '—'
}

export function isNationwideRow(
  sub: { subscription_type?: string | null } | null | undefined,
  nationwideOn: boolean | null | undefined,
): boolean {
  return nationwideOn === true && (sub?.subscription_type === 'basic_state' || sub?.subscription_type === 'premium_state')
}

// Where a subscription (or a payment for one) says it applies. With the
// nationwide switch ON a Basic / Premium row covers every state: its state is
// only the home state picked at sign-up, so it is never printed as the plan's
// place. Legacy state / county rows keep their place. `allStates` is the label
// for the nationwide case (staff: "All states", customers: "Every U.S. state").
export function subWhere(
  sub: { subscription_type?: string | null; state?: string | null; county?: string | null } | null | undefined,
  nationwideOn: boolean | null | undefined,
  allStates = 'All states',
  countySuffix = '',
): string {
  if (!sub) return ''
  if (isNationwideRow(sub, nationwideOn)) return allStates
  return sub.county ? `${sub.county}${countySuffix}, ${sub.state}` : sub.state || ''
}
