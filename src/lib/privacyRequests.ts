// Privacy requests on the admin user page (12/28): activity tracking on/off,
// deleting what we saved about a person, and a copy of it to send them. The
// server does and records the work (POST /api/admin/interest/*); this file
// only words the answers.
// @ts-ignore TS5097: the .ts extension lets a bare `node <file>.test.mts` load this (no allowImportingTsExtensions)
import { fmt } from './numberFormat.ts'

export type PrivacyAccount = { user_id: string; email: string | null; deleted: boolean; tracking_enabled: boolean; goat_searches: number }

/** What each delete covers: the server's delete-goat-searches and delete-data
 *  (activity records, hourly feature counts AND Goat Search questions, in one step). */
export type DeleteKind = 'searches' | 'all'

/** The accounts out of a lookup answer (one email can have an open account and
 *  deleted ones), or null when the answer is not usable. */
export function privacyAccounts(body: any): PrivacyAccount[] | null {
  if (!Array.isArray(body?.accounts) || !body.accounts.length) return null
  const out: PrivacyAccount[] = []
  for (const a of body.accounts) {
    if (typeof a?.user_id !== 'string' || typeof a.tracking_enabled !== 'boolean' || typeof a.goat_searches !== 'number') return null
    out.push({ user_id: a.user_id, email: a.email || null, deleted: a.deleted === true, tracking_enabled: a.tracking_enabled, goat_searches: a.goat_searches })
  }
  return out
}

/** What the file holds: exactly the parts of the server's export (_my_copy). */
export const COPY_HOLDS = 'Account details, plans, saved land, a list of their notes (not what the notes say), activity, Goat Search questions and answers, and how often they used each feature per day.'

const count = (n: number, one: string) => `${fmt(n, 'count')} ${one}${n === 1 ? '' : 's'}`

export function searchesLine(n: number): string {
  return n === 0 ? 'No saved Goat Search questions.' : `${count(n, 'saved Goat Search question')}.`
}

/** The confirm dialog: exactly what goes, what stays, and that it is final. */
export function deleteDialog(kind: DeleteKind, acct: PrivacyAccount, email: string): { title: string; what: string; notes: string[]; button: string } {
  const questions = acct.goat_searches === 1
    ? 'the 1 saved Goat Search question and its answer'
    : `all ${fmt(acct.goat_searches, 'count')} saved Goat Search questions and their answers`
  if (kind === 'searches') {
    return {
      title: 'Delete Goat Search questions?',
      what: `This permanently deletes ${questions} for ${email}. This cannot be undone.`,
      notes: acct.deleted ? ['Their account is already deleted.'] : ['Their activity records stay.', 'Their account and plan do not change.'],
      button: 'Delete questions',
    }
  }
  return {
    title: 'Delete all activity data?',
    what: `This permanently deletes every activity record (what they opened, filtered, searched, saved and ran reports on), the hourly counts of the features they used, and ${acct.goat_searches > 0 ? questions : 'any saved Goat Search questions'} for ${email}. This cannot be undone.`,
    notes: acct.deleted ? ['Their account is already deleted.'] : [
      'Their account, plan, saved land, notes and reports stay.',
      acct.tracking_enabled
        ? 'Activity tracking is on, so new activity is still recorded. Turn it off too if they asked for that.'
        : 'Activity tracking is off, so no new activity is recorded.',
    ],
    button: 'Delete all activity data',
  }
}

/** The server's counts after a delete. */
export function deletedLine(kind: DeleteKind, body: any): string {
  if (kind === 'searches') return `Deleted ${count(Number(body?.deleted) || 0, 'Goat Search question')}.`
  return `Deleted ${count(Number(body?.deleted_activity) || 0, 'activity record')}, ${count(Number(body?.deleted_hourly_counts) || 0, 'hourly feature count')} and ${count(Number(body?.deleted_goat_searches) || 0, 'Goat Search question')}.`
}

/** The website can be live before the server has these tools: a missing route
 *  answers 404 "Not Found" (a missing person answers "User not found"). */
export function toolMissing(status: number | null, detail: unknown): boolean {
  return status === 404 && (detail === 'Not Found' || typeof detail !== 'string')
}

/** Why a request did not work, in plain words. status null = no answer came back. */
export function privacyProblem(tool: 'lookup' | 'email' | 'opt-out' | 'delete' | 'export', status: number | null, detail: unknown): string {
  if (status === 401) return 'You were signed out. Sign in to continue.'
  if (status === 403) return 'Only Ground Goat admins can use this.'
  if (toolMissing(status, detail)) return 'This is not switched on yet. Nothing was changed.'
  if (status === 404 && tool === 'email') return 'No open or deleted account uses this email.'
  if (status === 404) return typeof detail === 'string' && detail !== 'User not found' ? `${detail}.` : 'This account no longer exists.'
  if (tool === 'delete' && status === 503 && typeof detail === 'string') return detail   // busy: the server says what was not deleted
  if (tool === 'delete') return 'The server did not confirm the delete, so it may or may not have finished. Deleting a second time is safe.'
  if (tool === 'opt-out') return 'The server did not confirm the change. Reload the page to see whether tracking is on or off.'
  if (tool === 'export') return 'The copy could not be made. The server did not answer.'
  if (tool === 'email') return 'The server did not answer, so this email was not looked up.'
  return 'These settings did not load. Reload the page to see them.'
}

/** ground-goat-data-jane-example-com-2026-12-29.json */
export function exportFileName(email: string, now: Date = new Date()): string {
  const who = (email || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'account'
  const two = (n: number) => String(n).padStart(2, '0')
  return `ground-goat-data-${who}-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.json`
}
