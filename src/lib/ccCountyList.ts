// Command Center county panel list (owner 12/27: no number may differ within
// a screen). In a 7 / 30 / 90 d All customers view the panel lists only the
// people the boxes count -- the server marks them with new_in_days; Now and
// the other views list everyone. A server without new_in_days keeps the old list.
type Row = { new_in_days?: number[] } & Record<string, any>

const inWindow = (per: number) => (p: Row) => !Array.isArray(p?.new_in_days) || p.new_in_days.includes(per)

export function countyList(d: any, mode: string | undefined, per: number | undefined): { people: Row[]; staff: Row[] } {
  const all: Row[] = d?.people || []
  const sb = mode === 'all' && d?.subs ? d.subs[String(per || 0)] : null
  if (!sb) return { people: all, staff: [] }
  const staff: Row[] = d?.staff || []
  return per ? { people: all.filter(inWindow(per)), staff: staff.filter(inWindow(per)) } : { people: all, staff }
}
