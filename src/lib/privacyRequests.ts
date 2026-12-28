// Privacy requests on the admin user page (12/28): activity tracking on/off and
// deleting saved Goat Search questions. The server does and records the work
// (POST /api/admin/interest/*); this file only words the answers.

export type PrivacyAccount = { user_id: string; tracking_enabled: boolean; goat_searches: number }

/** The account on screen out of the lookup answer, or null when the answer is not usable. */
export function privacyAccount(body: any, userId: string): PrivacyAccount | null {
  const a = Array.isArray(body?.accounts) ? body.accounts.find((x: any) => x?.user_id === userId) : null
  if (!a || typeof a.tracking_enabled !== 'boolean' || typeof a.goat_searches !== 'number') return null
  return { user_id: a.user_id, tracking_enabled: a.tracking_enabled, goat_searches: a.goat_searches }
}

export function searchesLine(n: number): string {
  return n === 0 ? 'No saved Goat Search questions.' : `${n} saved Goat Search question${n === 1 ? '' : 's'}.`
}

export function deleteWarning(n: number, email: string): string {
  return `Delete ${n === 1 ? 'the 1 saved Goat Search question and its answer' : `all ${n} saved Goat Search questions and answers`} for ${email}? This cannot be undone.`
}
