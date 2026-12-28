// The "Last Updated" date on the Terms of Service and the Privacy Policy.
//
// RELEASE DAY: put that day's date here, for example 'January 5, 2027'.
// It is the only line to change. Until it is a real date, `npm run build`
// and `npm test` both fail, so the pages cannot go live without one.
export const LEGAL_LAST_UPDATED: string = 'SET_ON_RELEASE_DAY'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export function isLegalDate(value: string): boolean {
  const m = /^([A-Z][a-z]+) ([1-9]\d?), (20\d\d)$/.exec(value)
  if (!m || !MONTHS.includes(m[1])) return false
  const month = MONTHS.indexOf(m[1])
  return new Date(Date.UTC(Number(m[3]), month, Number(m[2]))).getUTCMonth() === month
}

if (!isLegalDate(LEGAL_LAST_UPDATED)) {
  throw new Error(`Set LEGAL_LAST_UPDATED in src/lib/legalDate.ts to the release date, like "January 5, 2027" (it is "${LEGAL_LAST_UPDATED}")`)
}
