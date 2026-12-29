/**
 * Website state-gate (owner 2026-09-15, item 18): Premium subscribers
 * ('individual' account_type with an active premium_state subscription)
 * get the website Explore Map, limited to their subscribed state(s) — or
 * every state once the server's nationwide switch is ON (/me
 * nationwide_plan, CONTRACT §2.2). Basic stays app-only.
 *
 * Single source of truth for:
 *   - which account_types get an Explore Map / listings portal on the
 *     website at all (the four staff/firm roles, unconditionally, OR
 *     an 'individual' with the website map and a non-empty allowed_states
 *     array or a nationwide plan) — see ./accessGate
 *   - the shared "restricted" definition every UI surface (map banner,
 *     dimming, panel scope lines, /go redirect) uses to decide whether
 *     to show state-gate copy
 *   - shared copy formatting ("Illinois" / "Illinois and Iowa" /
 *     "Illinois, Iowa, and Missouri")
 *
 * Backend contract (Phase A, in progress): GET /api/auth/me returns
 * `allowed_states: string[] | null` — 2-letter abbrevs. null = staff/
 * firms (unlimited). [] = a premium_state subscription with no states
 * on it, which never reaches restricted-user UI because
 * isAllowedForExplore already rejects it at the gate (same as no
 * subscription at all).
 */
import { STATE_NAMES } from '@/components/map/mapConstants'

// The gate itself lives in ./accessGate (import-free, so its unit test runs
// under plain node); re-exported here so every page keeps one import path.
export {
  ALLOWED_ROLES, getAllowedStates, isRestrictedIndividual, isAppOnlySubscriber,
  isAllowedForExplore, isNationwidePlan, canUseLayersAndPlaces, tutorialsBackHref, tutorialsRedirect,
} from './accessGate'

// Shared "restricted" definition for UI surfaces that already have an
// `allowedStates` value in hand (not a raw /me payload): every call site
// below just checks `allowedStates != null` inline rather than through a
// helper — a user reaches gated UI with a non-null array only via
// isRestrictedIndividual above (staff/firms always carry null), so a
// plain non-null check is already equivalent to "state-limited" for
// anyone past the gate.

/** "Illinois" / "Illinois and Iowa" / "Illinois, Iowa, and Missouri" —
 *  shared copy for the map banner, panel scope lines, and the /go
 *  out-of-plan toast. Unknown abbrevs fall back to the raw code. */
export function formatStateList(abbrevs: string[]): string {
  const names = abbrevs.map((a) => STATE_NAMES[a] || a)
  if (names.length === 0) return ''
  if (names.length === 1) return names[0]
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`
}
