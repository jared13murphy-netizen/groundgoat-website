// Command Center county panel list (owner 12/27: no number may differ within
// a screen). In All customers the panel lists exactly the people the boxes
// count: in a 7 / 30 / 90 d view those whose new_in_days holds the period, in
// Now those marked 0 -- only when the server marks Now (new_in_days_now).
// Other views, and an older server, list everyone.
type Row = { new_in_days?: number[] } & Record<string, any>

const inWindow = (per: number) => (p: Row) => !Array.isArray(p?.new_in_days) || p.new_in_days.includes(per)

export function countyList(d: any, mode: string | undefined, per: number | undefined): { people: Row[]; staff: Row[] } {
  const all: Row[] = d?.people || []
  const sb = mode === 'all' && d?.subs ? d.subs[String(per || 0)] : null
  if (!sb) return { people: all, staff: [] }
  const staff: Row[] = d?.staff || []
  const p = Number(per || 0)
  if (!p && !d.new_in_days_now) return { people: all, staff }
  return { people: all.filter(inWindow(p)), staff: staff.filter(inWindow(p)) }
}

/** The panel's line when its list is empty. */
export function countyEmpty(d: any, mode: string | undefined, per: number | undefined): string {
  if (!(mode === 'all' && d?.subs)) return 'nobody lives here'
  return per ? `nobody new in ${per} days` : 'no subscribers here now'
}
