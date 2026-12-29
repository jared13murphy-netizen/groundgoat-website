// Words for the audit log's one-letter actions (Admin > Activity). I / U / D
// come from the database trigger; V is a staff member looking at a person's
// activity or privacy settings (backend user_interest.py _audit).

const LABELS: Record<string, string> = { I: 'Created', U: 'Updated', D: 'Deleted', V: 'Viewed' }

/** The backend's `source` on every row user_interest.py writes. */
const PRIVACY_SOURCE = 'admin privacy request'

export function auditActionLabel(op: string): string {
  return LABELS[op] || 'Other'
}

/** One line saying what happened, shown after the action word. */
export function auditSummary(r: { operation: string; table_name: string; changed_columns?: string[] | null; source?: string | null; note?: string | null }): string {
  // These rows carry a plain sentence; the filters after it (JSON) are for the detail.
  if (r.note && (r.operation === 'V' || r.source === PRIVACY_SOURCE)) return r.note.replace(/:\s*\{[\s\S]*$/, '').replace(/^viewed /, '')
  if (r.operation === 'V') return r.table_name
  if (r.operation === 'I') return `created in ${r.table_name}`
  if (r.operation === 'D') return `deleted from ${r.table_name}`
  const cols = r.changed_columns || []
  if (!cols.length) return `updated ${r.table_name}`
  if (cols.length === 1) return `${r.table_name}.${cols[0]}`
  if (cols.length <= 3) return `${r.table_name} · ${cols.join(', ')}`
  return `${r.table_name} · ${cols.slice(0, 3).join(', ')} +${cols.length - 3} more`
}
