// The ONE check for every place the site navigates to a URL taken from a
// query string or storage (?redirect=, ?next=, saved return paths).
// Only a same-site relative path passes: it starts with a single "/", is not
// protocol-relative ("//host", "/\host"), carries no scheme, no control
// characters or whitespace tricks, and stays safe after decoding once.
// Anything else -> the fallback. Import-free so node can test it directly.

const BAD_CHARS = /[\u0000-\u001F\u007F\s\\]/ // control chars, any whitespace, backslash

function isSafePath(p: string): boolean {
  if (!p || p.length > 2048) return false
  if (p[0] !== '/') return false
  if (p[1] === '/' || p[1] === '\\') return false
  if (BAD_CHARS.test(p)) return false
  // "/x:..." style scheme tricks and "@" host confusion in the path part.
  const path = p.split(/[?#]/, 1)[0]
  if (path.includes('@') || path.includes(':')) return false
  return true
}

export function safeRedirect(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback
  if (!isSafePath(raw)) return fallback
  let decoded: string
  try { decoded = decodeURIComponent(raw) } catch { return fallback }
  // Decoded once and re-checked: the path part must still be a plain
  // same-site path (no "//", "/\\", scheme, "@", whitespace or control
  // characters); an encoded space in the query string is fine.
  if (decoded !== raw) {
    const path = decoded.split(/[?#]/, 1)[0]
    if (!isSafePath(path)) return fallback
    if (/[\u0000-\u001F\u007F\u2028\u2029]/.test(decoded)) return fallback
  }
  // Final belt-and-braces: resolve against a dummy origin; must stay on it.
  try {
    const u = new URL(raw, 'https://same.invalid')
    if (u.origin !== 'https://same.invalid') return fallback
  } catch { return fallback }
  return raw
}
