/**
 * Who gets the website map, from a GET /api/auth/me payload (CONTRACT §2.2,
 * W1). Re-exported by @/lib/stateAccess, which every page imports.
 *
 *   - the four staff/firm account_types: always (allowed_states null)
 *   - an 'individual' with the website map (can_use_web_map, Premium):
 *       switch OFF  a non-empty allowed_states array (their states)
 *       switch ON   nationwide_plan true: every state, allowed_states is
 *                   ignored (it still lists their row states for older tabs)
 *   - Basic (can_use_web_map false) is app-only on the website either way.
 *
 * Works with an older server (no nationwide_plan field = OFF) and a newer
 * one with the switch OFF (nationwide_plan false).
 *
 * No imports on purpose, so `node src/lib/accessGate.test.mts` runs it.
 */

// The four account_types the backend has always allowed on the website
// Explore Map / listings portal, unconditionally (their allowed_states
// is null — unlimited). Individual Premium subscribers are admitted
// separately, via isRestrictedIndividual below.
export const ALLOWED_ROLES = ['groundgoat_admin', 'groundgoat_sales', 'firm_admin', 'firm_user']

/** The server says this person's Basic/Premium plan covers every state. */
export function isNationwidePlan(me: any): boolean {
  return me?.nationwide_plan === true
}

const hasStateList = (me: any) => Array.isArray(me?.allowed_states) && me.allowed_states.length > 0

/** Pulls allowed_states off a /api/auth/me payload. null = every state
 *  (staff, firms, and a nationwide plan). Anything other than a real array
 *  (missing field, null, malformed) also reads as null here — the gate
 *  functions below are what actually decide access, so a malformed field
 *  can't accidentally grant it. */
export function getAllowedStates(me: any): string[] | null {
  if (isNationwidePlan(me)) return null
  const v = me?.allowed_states
  return Array.isArray(v) ? v : null
}

/** An 'individual' subscriber admitted to the website map (Premium) —
 *  never true for a staff/firm role. Named for its switch-OFF meaning
 *  (limited to their states); with the switch ON it is every state. */
export function isRestrictedIndividual(me: any): boolean {
  if (me?.account_type !== 'individual') return false
  // Switch ON: the server must say yes to the website map outright.
  if (isNationwidePlan(me)) return me?.can_use_web_map === true
  // Switch OFF (today): allowed_states also counts Basic, which is
  // app-only, so the website map additionally needs can_use_web_map.
  return hasStateList(me) && me?.can_use_web_map !== false
}

/** A Basic subscriber: has data, but only in the app (owner 10/5). */
export function isAppOnlySubscriber(me: any): boolean {
  return me?.account_type === 'individual' && me?.can_use_web_map === false
    && (isNationwidePlan(me) || hasStateList(me))
}

/** Who gets an Explore Map / listings portal on the website at all. */
export function isAllowedForExplore(me: any): boolean {
  return ALLOWED_ROLES.includes(me?.account_type) || isRestrictedIndividual(me)
}

/** Layers and Places (owner 12/17, 12/28): every paying subscriber (Basic,
 *  Premium, firms) and staff, never only Premium. The server's answer
 *  (get_layers_entitlement); a Basic subscriber still has no website map
 *  to see them on. The admin check covers an older server without the field. */
export function canUseLayersAndPlaces(me: any): boolean {
  return me?.can_use_layers === true || me?.account_type === 'groundgoat_admin'
}

/** Where /tutorials' Back link goes (CONTRACT §8): the map for anyone who
 *  has it, else the account page. */
export function tutorialsBackHref(me: any): '/access' | '/account' {
  return me?.can_use_web_map === true || ALLOWED_ROLES.includes(me?.account_type) ? '/access' : '/account'
}

/** /signin's ?redirect= (CONTRACT §8): /tutorials is honoured for EVERY
 *  signed-in user, before the role branches; /access paths for map users.
 *  Returns the tutorials path, or null when the role decides. */
export function tutorialsRedirect(redirect: string | null | undefined): string | null {
  const r = redirect || ''
  return /^\/tutorials(\?|$)/.test(r) ? r : null
}
