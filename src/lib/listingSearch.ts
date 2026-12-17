/**
 * Free-text matcher for the Auctions / Results slide-out panels.
 *
 * The server already searched; this browser filter must AGREE with it and
 * never drop a row the server returned for a place search (12/17). It reads
 * the query the same way the server does:
 *
 *  - "Story County" / "Story Co." / "Story Parish" → the county named Story,
 *    by WHOLE name (Clay is not Clayton); the words County / Parish / Co.
 *    are never themselves required to match.
 *  - "Story County, IA" / "Story County Iowa" / "Story, IA" / "Hancock IL"
 *    → that county in that state only.
 *  - A state alone — 2-letter code ("ia", "CO" = Colorado) or full name
 *    ("Iowa", "New York") — is that state only. Codes never match inside
 *    words ("ia" is not in "Indiana"), and "Kansas" is not "Arkansas".
 *  - Listings may store the state as a code or as a full name; both match.
 *  - Anything else (multi-word counties like "De Witt", company names) keeps
 *    the old rule: every word must be found in the county, the state or the
 *    company name.
 *
 * Returns true for an empty query. No imports, so node can test it directly.
 */

const STATES: Record<string, string> = {
  AL: 'alabama', AK: 'alaska', AZ: 'arizona', AR: 'arkansas', CA: 'california', CO: 'colorado',
  CT: 'connecticut', DE: 'delaware', DC: 'district of columbia', FL: 'florida', GA: 'georgia',
  HI: 'hawaii', ID: 'idaho', IL: 'illinois', IN: 'indiana', IA: 'iowa', KS: 'kansas', KY: 'kentucky',
  LA: 'louisiana', ME: 'maine', MD: 'maryland', MA: 'massachusetts', MI: 'michigan', MN: 'minnesota',
  MS: 'mississippi', MO: 'missouri', MT: 'montana', NE: 'nebraska', NV: 'nevada', NH: 'new hampshire',
  NJ: 'new jersey', NM: 'new mexico', NY: 'new york', NC: 'north carolina', ND: 'north dakota',
  OH: 'ohio', OK: 'oklahoma', OR: 'oregon', PA: 'pennsylvania', RI: 'rhode island', SC: 'south carolina',
  SD: 'south dakota', TN: 'tennessee', TX: 'texas', UT: 'utah', VT: 'vermont', VA: 'virginia',
  WA: 'washington', WV: 'west virginia', WI: 'wisconsin', WY: 'wyoming',
}
const BY_NAME: Record<string, string> = Object.fromEntries(Object.entries(STATES).map(([c, n]) => [n, c]))

const clean = (s: string) => s.toLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim()

/** A state code from a code or a full name ("ia", "Iowa", "IA" → "IA"), else null. */
export function stateCode(v: string | null | undefined): string | null {
  const s = clean(String(v ?? ''))
  if (!s) return null
  if (s.length === 2 && STATES[s.toUpperCase()]) return s.toUpperCase()
  return BY_NAME[s] ?? null
}

const COUNTY_WORD = /\s+(county|parish|co)$/
/** "Story County" / "story co." / "Story Parish" → "story" (and whether a suffix was typed). */
function countyName(s: string): { name: string; suffix: boolean } {
  const c = clean(s)
  const name = c.replace(COUNTY_WORD, '').trim()
  return { name, suffix: name !== c }
}

export interface ParsedListingQuery {
  /** Only this state (code), or null for any state. */
  state: string | null
  /** Whole county name (lower case, no County/Parish/Co.), or null. */
  county: string | null
  /** Words for the old every-word rule, when the query is not a place. */
  words: string[] | null
  /** The place part as typed (cleaned), so a company called e.g. "Smith
   *  Land Co" still matches "Smith Land Co". */
  text?: string
}

export function parseListingQuery(raw: string | null | undefined): ParsedListingQuery | null {
  const q = String(raw ?? '').trim()
  if (!q) return null

  // A state alone.
  const alone = stateCode(q)
  if (alone) return { state: alone, county: null, words: null }

  let state: string | null = null
  let rest = q
  const comma = q.lastIndexOf(',')
  if (comma >= 0) {
    const tail = stateCode(q.slice(comma + 1))
    if (tail) { state = tail; rest = q.slice(0, comma) }
  } else {
    // Trailing state name ("Story County Iowa", "Kings New York") or code
    // ("Hancock IL"). "co" after a name is the County abbreviation, not Colorado.
    const words = clean(q).split(' ')
    for (const n of [2, 1]) {
      if (words.length <= n) continue
      const tail = words.slice(-n).join(' ')
      const code = tail.length === 2 ? (tail === 'co' ? null : stateCode(tail)) : (BY_NAME[tail] ?? null)
      if (code) { state = code; rest = words.slice(0, -n).join(' '); break }
    }
  }

  const { name, suffix } = countyName(rest)
  if (suffix || state) return { state, county: name || null, words: null, text: clean(rest) }
  return { state: null, county: null, words: clean(q).replace(/,/g, ' ').split(' ').filter(Boolean) }
}

export function listingMatchesSearch(
  listing: {
    county?: string | null
    state?: string | null
    company_name?: string | null
    company?: { name?: string | null } | null
  },
  rawQuery: string | null | undefined,
): boolean {
  const p = parseListingQuery(rawQuery)
  if (!p) return true

  const code = stateCode(listing?.state)
  const county = countyName(String(listing?.county ?? '')).name
  const company = clean(String(listing?.company?.name ?? listing?.company_name ?? ''))

  if (p.words) {
    const stateWords = code ? [code.toLowerCase(), ...STATES[code].split(' ')] : []
    return p.words.every((w) =>
      county.includes(w) || company.includes(w) || stateWords.includes(w)
      || (!!code && STATES[code].startsWith(w) && w.length >= 3))
  }
  if (p.state && code !== p.state) return false
  if (!p.county) return true
  // By whole county name; a company of that name (as typed) also counts.
  return county === p.county || (!!p.text && company.includes(p.text)) || (!!p.state && company.includes(p.county))
}
