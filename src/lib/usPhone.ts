// The server's phone rule (schemas.normalize_us_phone), checked on the page
// so nobody is refused later, on a screen where the phone box is not shown
// (found 12/20: the page took any 10 digits; the server refuses an area code
// or exchange that starts with 0 or 1). Import-free so node can run its test.

/** The 10 digits of a US number, or null when it is not one. */
export function usPhoneDigits(raw: string | null | undefined): string | null {
  let d = String(raw ?? '').replace(/\D/g, '')
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1)
  if (d.length !== 10) return null
  if ('01'.includes(d[0]) || '01'.includes(d[3])) return null
  return d
}

export function isUsPhone(raw: string | null | undefined): boolean {
  return usPhoneDigits(raw) !== null
}
