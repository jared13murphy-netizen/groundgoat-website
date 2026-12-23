/**
 * THE land-state rule (owner 12/23): a soil rating's method is ALWAYS chosen
 * from the land's own state (the tract's / parcel's location), never the
 * listing's state or a default.
 *
 * Mirror of the backend soil_rating_registry (display_type_for_state): the
 * six states with a native index; every other lower-48 state rates with
 * NCCPI. Used only where a screen has no stored soil_rating_type to show
 * (soilRatingLabel's rule: the record's own type wins).
 */

const NATIVE: Record<string, string> = { IA: 'CSR2', IL: 'PI', IN: 'WAPI', MN: 'CPI', ND: 'PI', SD: 'PI' }

export const LOWER_48 = new Set([
  'AL', 'AR', 'AZ', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA', 'IA', 'ID', 'IL',
  'IN', 'KS', 'KY', 'LA', 'MA', 'MD', 'ME', 'MI', 'MN', 'MO', 'MS', 'MT',
  'NC', 'ND', 'NE', 'NH', 'NJ', 'NM', 'NV', 'NY', 'OH', 'OK', 'OR', 'PA',
  'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VA', 'VT', 'WA', 'WI', 'WV', 'WY',
])

/** The land's method, or null when the land's state is unknown (no default). */
export function methodForLand(landState?: string | null): string | null {
  const st = (landState || '').trim().toUpperCase()
  if (!LOWER_48.has(st)) return null
  return NATIVE[st] ?? 'NCCPI'
}

/** A tract's rating label: its own stored type, else its LAND's method, else 'Soil'. */
export function tractRatingLabel(tract?: { soil_rating_type?: string | null; state_abbr?: string | null } | null): string {
  return tract?.soil_rating_type || methodForLand(tract?.state_abbr) || 'Soil'
}
