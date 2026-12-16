// Alert states (GET/PUT /api/me/alert-states, backend main.py): with the
// nationwide switch ON a Basic / Premium plan covers every state, and the
// person picks which states they get alerts for. Same rules as the app's
// editor (mob-nw utils/nationwide.js): unique sorted 2-letter codes, at
// least one state to save (turning alerts off is the notifications switch),
// "All states" / "None" shortcuts. The server keeps an existing subscriber's
// original states and starts a new one on their home state; the website
// only shows and saves what the server says. Import-free for node tests.

export const ALL_US_STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY',
  'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND',
  'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
]

export interface AlertStateOption { abbrev: string; name: string }
export interface AlertStatesData { states: string[]; allStates: AlertStateOption[]; editable: boolean }

const code = (v: unknown): string | null => {
  if (typeof v !== 'string') return null
  const s = v.trim().toUpperCase()
  return /^[A-Z]{2}$/.test(s) ? s : null
}

/** Unique, sorted, valid 2-letter codes. */
export function normalizeAlertStates(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  return Array.from(new Set(list.map(code).filter((s): s is string => !!s))).sort()
}

/** The GET answer read safely; null = no editor (older server, failure, junk). */
export function parseAlertStates(raw: unknown, names: Record<string, string> = {}): AlertStatesData | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as Record<string, unknown>).states)) return null
  const r = raw as Record<string, unknown>
  let all: AlertStateOption[] = Array.isArray(r.all_states)
    ? r.all_states.flatMap((s) => {
      if (!s || typeof s !== 'object') return []
      const o = s as Record<string, unknown>
      const abbrev = code(o.abbrev)
      if (!abbrev) return []
      return [{ abbrev, name: typeof o.name === 'string' && o.name.trim() ? o.name : (names[abbrev] || abbrev) }]
    })
    : []
  if (!all.length) all = ALL_US_STATES.map((abbrev) => ({ abbrev, name: names[abbrev] || abbrev }))
  all.sort((a, b) => a.name.localeCompare(b.name))
  return { states: normalizeAlertStates(r.states), allStates: all, editable: r.editable === true }
}

/** Shown only for an editable plan, and only when the nationwide switch is ON. */
export function showAlertStatesEditor(data: AlertStatesData | null, nationwideOn: boolean): boolean {
  return !!data && data.editable && nationwideOn
}

/** "Iowa and Illinois" / "Iowa, Illinois and 3 more" / "Every state". */
export function alertStatesSummary(states: unknown, names: Record<string, string> = {}): string {
  const list = normalizeAlertStates(states)
  if (!list.length) return 'No states'
  if (list.length >= ALL_US_STATES.length) return 'Every state'
  const named = list.map((s) => names[s] || s).sort((a, b) => a.localeCompare(b))
  if (named.length === 1) return named[0]
  if (named.length === 2) return `${named[0]} and ${named[1]}`
  if (named.length === 3) return `${named[0]}, ${named[1]} and ${named[2]}`
  return `${named[0]}, ${named[1]} and ${named.length - 2} more`
}

/** Counties load per state on open once there are more than this many. */
export const EAGER_COUNTY_STATES = 8
export function lazyCountyLoading(editorShown: boolean, stateCount: number): boolean {
  return editorShown && stateCount > EAGER_COUNTY_STATES
}
