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
