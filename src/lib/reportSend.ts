// "Make this report", sent so it can never be lost or made twice (12/30).
//
// The server accepts every report and builds them in turn, so there is
// nothing to hold back or count here: send it once, then watch it. When no
// real answer comes back (connection dropped, a deploy, any 429 / 5xx) the
// SAME request is sent again by itself with the same client_key, and the
// server answers with the report the first send made. A new press is a new
// key. Every report the website asks for goes through here.
import { fetchWithAuth } from '@/lib/fetchWithAuth'
import { AskAgain, isTransientStatus, keepTrying, newRequestId } from '@/lib/keepTrying'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

/** 2 s, 4 s, 8 s, then every 15 s: about ten minutes in all. */
export const REPORT_SEND_TRIES = 43

/** Resolves with the server's answer; the last one when every try got none. */
export async function sendReportRequest(
  path: '/api/reports/jobs' | '/api/mapping/reports', body: Record<string, unknown>,
): Promise<Response> {
  const init: RequestInit = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, client_key: newRequestId() }),
  }
  return keepTrying(async (tries) => {
    const res = await fetchWithAuth(`${API_URL}${path}`, init)
    if (isTransientStatus(res.status) && tries + 1 < REPORT_SEND_TRIES) throw new AskAgain(`HTTP ${res.status}`)
    return res
  }, { maxTries: REPORT_SEND_TRIES })
}
