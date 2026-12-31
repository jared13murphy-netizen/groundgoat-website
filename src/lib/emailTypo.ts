// A mistyped mail domain (gmial.com) means the sign-up code goes nowhere.
// Only ever a suggestion: nothing is blocked. Import-free so node can test it.
const FIXES: Record<string, string[]> = {
  'gmail.com': ['gmial.com', 'gmai.com', 'gmal.com', 'gamil.com', 'gnail.com', 'gmaill.com', 'gmail.co', 'gmail.con', 'gmail.cm', 'gmail.om', 'gmail.cmo'],
  'yahoo.com': ['yaho.com', 'yahooo.com', 'yhoo.com', 'yahoo.con', 'yahoo.co', 'yahoo.cm'],
  'hotmail.com': ['hotmial.com', 'hotmai.com', 'hotmal.com', 'hotmail.con', 'hotmail.co'],
  'outlook.com': ['outlok.com', 'outloo.com', 'outlook.con', 'outlook.co'],
  'icloud.com': ['iclould.com', 'icoud.com', 'icloud.con', 'icloud.co'],
  'aol.com': ['aol.con', 'aol.co'],
}

/** The address with the domain put right, or null when it does not look mistyped. */
export function emailSuggestion(email: string): string | null {
  const [name, domain, extra] = (email || '').trim().toLowerCase().split('@')
  if (!name || !domain || extra !== undefined) return null
  const good = Object.keys(FIXES).find(d => FIXES[d].includes(domain))
  return good ? `${name}@${good}` : null
}
