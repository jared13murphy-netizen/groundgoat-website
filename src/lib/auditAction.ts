// Words for the audit log's one-letter actions (Admin > Activity). I / U / D
// come from the database trigger. The backend's user_interest.py (_audit) also
// writes rows for privacy requests: there the letter is about our own tables
// (turning tracking ON deletes an opt-out row), so those rows read as a
// sentence of their own instead of the letter's word.
// @ts-ignore TS5097: the .ts extension lets a bare `node <file>.test.mts` load this (no allowImportingTsExtensions)
import { fmt } from './numberFormat.ts'

type Row = { operation: string; table_name: string; changed_columns?: string[] | null; source?: string | null; note?: string | null }

const LABELS: Record<string, string> = { I: 'Created', U: 'Updated', D: 'Deleted', V: 'Viewed' }

/** The backend's `source` on every row user_interest.py writes. */
const PRIVACY_SOURCE = 'admin privacy request'

export function auditActionLabel(op: string): string {
  return LABELS[op] || 'Other'
}

const count = (n: string, one: string, many: string) => `${fmt(Number(n), 'count')} ${Number(n) === 1 ? one : many}`
const records = (n: string) => count(n, 'activity record', 'activity records')
const questions = (n: string) => count(n, 'Goat Search question', 'Goat Search questions')

// Every note user_interest.py writes, and the sentence staff read.
const SENTENCES: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^viewed the activity of (\d+) people\b/, (m) => `Viewed the activity of ${count(m[1], 'person', 'people')}`],
  [/^looked up for a privacy request$/, () => 'Looked up this person for a privacy request'],
  [/^activity tracking turned (on|off)$/, (m) => `Turned activity tracking ${m[1]} for this person`],
  [/^(\d+) activity records and (\d+) hourly feature counts deleted at the person's request$/,
    (m) => `Deleted ${records(m[1])} and ${count(m[2], 'hourly feature count', 'hourly feature counts')} at the person's request`],
  [/^(\d+) Goat Search questions and answers deleted at the person's request$/,
    (m) => `Deleted ${count(m[1], 'Goat Search question and its answer', 'Goat Search questions and their answers')} at the person's request`],
  [/^copy of the person's data made: (\d+) activity records, (\d+) Goat Search questions$/,
    (m) => `Made a copy of the person's data, with ${records(m[1])} and ${questions(m[2])}`],
]

/** A privacy request's whole sentence, or null for every other row. */
export function privacySentence(r: Row): string | null {
  if (r.source !== PRIVACY_SOURCE || !r.note) return null
  for (const [re, say] of SENTENCES) {
    const m = r.note.match(re)
    if (m) return say(m)
  }
  // A note this page does not know yet: its own words, without a wrong verb in front.
  const note = r.note.replace(/:\s*\{[\s\S]*$/, '')
  return note.charAt(0).toUpperCase() + note.slice(1)
}

/** What staff asked for when they viewed people's activity ("days 90, state IA"), or null. */
export function privacyAskedFor(r: Row): string | null {
  const json = r.source === PRIVACY_SOURCE ? r.note?.match(/:\s*(\{[\s\S]*\})$/) : null
  if (!json) return null
  try {
    return Object.entries(JSON.parse(json[1])).map(([k, v]) => `${k.replace(/_/g, ' ')} ${v}`).join(', ') || null
  } catch { return null }
}

/** One line saying what happened, shown after the action word. */
export function auditSummary(r: Row): string {
  if (r.operation === 'V') return r.table_name
  if (r.operation === 'I') return `created in ${r.table_name}`
  if (r.operation === 'D') return `deleted from ${r.table_name}`
  const cols = r.changed_columns || []
  if (!cols.length) return `updated ${r.table_name}`
  if (cols.length === 1) return `${r.table_name}.${cols[0]}`
  if (cols.length <= 3) return `${r.table_name} · ${cols.join(', ')}`
  return `${r.table_name} · ${cols.slice(0, 3).join(', ')} +${cols.length - 3} more`
}
