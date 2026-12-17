// "The price changed since it was shown" answers (sixth review 12/16).
// POST /api/firms/invite answers 409 {code: "quote_changed", detail, quote:
// <fresh add-user quote> | null} (firm_routes._quote_changed_response).
// The same shape is accepted from POST /api/subscriptions/upgrade-plan in
// case the server sends it there. Import-free for node tests.

export interface QuoteChanged { detail: string; fresh: Record<string, unknown> | null }

const DEFAULT_DETAIL = 'The price has changed since it was shown. Nothing was charged. Please check the new price and confirm again.'

export function readQuoteChanged(status: number, body: unknown): QuoteChanged | null {
  if (status !== 409 || !body || typeof body !== 'object' || Array.isArray(body)) return null
  const b = body as Record<string, unknown>
  const code = typeof b.code === 'string' ? b.code : ''
  const detail = typeof b.detail === 'string' ? b.detail : ''
  if (code !== 'quote_changed' && !/quote/i.test(code)) return null
  const q = b.quote
  return {
    detail: detail || DEFAULT_DETAIL,
    fresh: q && typeof q === 'object' && !Array.isArray(q) ? q as Record<string, unknown> : null,
  }
}

/** Re-ask a quote this old (device clock, from when it arrived): the server
 *  honours one for 30 minutes (firm_pricing.QUOTE_VALID_S). */
export const QUOTE_REFRESH_MS = 25 * 60 * 1000
export function quoteIsStale(receivedAtMs: number, nowMs: number): boolean {
  const age = nowMs - receivedAtMs
  return !(age >= 0 && age < QUOTE_REFRESH_MS)
}

/** `{quote_ts}` for a request body, from any quote/preview the server sent. */
export function quoteTsField(raw: unknown): { quote_ts?: number } {
  if (!raw || typeof raw !== 'object') return {}
  const ts = (raw as Record<string, unknown>).quote_ts
  return typeof ts === 'number' && Number.isFinite(ts) ? { quote_ts: Math.trunc(ts) } : {}
}
