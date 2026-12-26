// Owner 12/26: customers never see wording that makes us look like we are
// missing data. ONE rule for every screen:
//   - a figure we don't have hides its label AND its dash (no "Sale Price —"
//     row or tile);
//   - a line whose value would be a placeholder ("TBD", "Unknown",
//     "Unknown Company", "N/A", "Not available" …) is hidden the same way.
// Exception kept by owner rule (12/10, 12/24): the soil rating on ground with
// no tillable / no rating shows a dash — callers keep that tile on purpose.
//
// Zero imports: runnable with `node src/lib/missingValue.test.mts`.

const PLACEHOLDER = /^(?:\$?\s*[—–-]+\s*(?:\/\s*ac(?:re)?)?|tbd|tba|unknown(?:\s+(?:company|owner|county|state))?|n\/?a|not\s+available|not\s+provided|not\s+applicable|unavailable|none|null|undefined|nan)$/i

/** true when a value is nothing we would print: null/empty, a dash ("—",
 *  "$—", "$—/ac"), or a placeholder word ("TBD", "Unknown Company", "N/A"). */
export function isMissingValue(v: unknown): boolean {
  if (v == null) return true
  if (typeof v === 'number') return !Number.isFinite(v)
  if (typeof v !== 'string') return false
  const s = v.trim()
  return s === '' || PLACEHOLDER.test(s)
}

/** The value when it is a real one, else null (= hide the line). */
export function shownValue<T>(v: T): T | null {
  return isMissingValue(v) ? null : v
}

