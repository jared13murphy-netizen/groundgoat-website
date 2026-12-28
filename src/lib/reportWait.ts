// Waiting for a report the server is building (owner 12/28: "I never want to
// ask someone to try to download a report again"). The client never gives up
// on a report because it is slow: it keeps checking the SAME report (no new
// one is made), every few seconds at first, then every 15 s, for up to an
// hour. The server retries a failing build on its own (report_jobs
// _retry_later_or_fail, about a day); only an answer that the report really
// ended is shown as an end, and never with "try again" or a raw error.

/** Checks every `baseMs` for this long, then every SLOW_POLL_MS. */
export const REPORT_FAST_WAIT_MS = 5 * 60 * 1000
export const REPORT_SLOW_POLL_MS = 15_000
/** The longest a page keeps checking one report. */
export const REPORT_MAX_WAIT_MS = 60 * 60 * 1000

/** The one line for a report that really ended (or went past the hour). */
export const REPORT_ENDED_TEXT = 'This report did not finish.'
/** The server stopped a report that was too big to build. */
export const REPORT_TOO_MANY_COMPS_TEXT = 'This report has too many comparables to build. Build it with fewer comparables.'
/** Past the hour, a queued parcel / tract report is handed to the floating
 *  report indicator, which downloads it when it finishes (it lists the
 *  account's reports from the server, so a reload keeps it too). */
export const REPORT_HANDED_TO_INDICATOR_TEXT = "This report is still building. It will download by itself when it's ready."

/** A status check's answer that ends the wait at once: 401 signed out
 *  (fetchWithAuth already sends a truly signed-out person to /signin), 403
 *  no report access (the upgrade path), 404 / 410 the server no longer has
 *  the report. null = keep waiting. */
export type ReportStop = 'signedout' | 'upgrade' | 'gone'
export function reportPollStop(status: number): ReportStop | null {
  if (status === 401) return 'signedout'
  if (status === 403) return 'upgrade'
  if (status === 404 || status === 410) return 'gone'
  return null
}
/** What the customer reads when a wait stops for that reason. */
export function reportStopText(stop: ReportStop): string {
  if (stop === 'signedout') return 'You were signed out. Sign in to get this report.'
  if (stop === 'upgrade') return 'Reports are part of Premium.'
  return REPORT_ENDED_TEXT
}

export function reportPollDelayMs(elapsedMs: number, baseMs: number): number {
  return elapsedMs < REPORT_FAST_WAIT_MS ? baseMs : REPORT_SLOW_POLL_MS
}

export function reportStillWaiting(elapsedMs: number): boolean {
  return elapsedMs < REPORT_MAX_WAIT_MS
}

/** The server's words for an ended report, unless they ask the customer to
 *  do it again or read like a program error (older servers said "Please try
 *  again, or build it with fewer comparables" or "ValueError: ..."). */
export function reportErrorText(raw: unknown): string {
  const m = typeof raw === 'string' ? raw.trim() : ''
  if (!m) return REPORT_ENDED_TEXT
  // report_jobs TIMEOUT_MESSAGE / ATTEMPTS_MESSAGE on main ("...took too long
  // to build and was stopped" / "...after several tries", both ending "Please
  // try again, or build it with fewer comparables."): keep the one useful step.
  if (/fewer comparables/i.test(m)) return REPORT_TOO_MANY_COMPS_TEXT
  if (/try\s+(it\s+|this\s+|that\s+)?again|retry|build it again|again later/i.test(m)) return REPORT_ENDED_TEXT
  if (/^[A-Za-z_.]*(Error|Exception)\b|[A-Za-z_]\w*(Error|Exception)(:|\b(?= ))|Traceback|\bHTTP \d{3}\b|status \d{3}|\(\d{3}\)/.test(m)) return REPORT_ENDED_TEXT
  return m
}

/** Waits between the tries of a finished report's download. */
export const REPORT_DOWNLOAD_WAITS_MS = [2000, 5000] as const

/** A finished report's download, tried again by itself (REPORT_DOWNLOAD_WAITS_MS
 *  between tries) when it got no file: a thrown network error, a 5xx (the
 *  server says "still being fetched"), or an empty body. A 4xx is final and
 *  comes back as its status (the card decides: reportPollStop). Safe to
 *  repeat: the server keeps the file until its sweep. */
export async function downloadWithRetry<T>(
  once: () => Promise<{ status: number; value: T | null }>,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise<void>((r) => setTimeout(r, ms)),
): Promise<{ value: T } | { value: null; status: number | null }> {
  for (let n = 0; ; n++) {
    let status: number | null = null
    try {
      const got = await once()
      if (got.value != null && got.status < 400) return { value: got.value }
      status = got.status
      if (got.status >= 400 && got.status < 500) return { value: null, status }
    } catch { /* no answer: tried again below */ }
    if (n >= REPORT_DOWNLOAD_WAITS_MS.length) return { value: null, status }
    await sleep(REPORT_DOWNLOAD_WAITS_MS[n])
  }
}

/** What the Reports panel says when a send ends with some reports not
 *  finished (sandbox proof 12/28). A report handed to the floating indicator
 *  is still building, not failed; a real failure is named once, with a
 *  reason after the dash only when it adds something (too many comparables). */
export function reportSendOutcome(
  done: number,
  total: number,
  failed: readonly { name: string; error: string }[],
): { ok: boolean; text: string } {
  const still = failed.filter((f) => f.error === REPORT_HANDED_TO_INDICATOR_TEXT)
  const ended = failed.filter((f) => f.error !== REPORT_HANDED_TO_INDICATOR_TEXT)
  if (total <= 1) {
    if (still.length) return { ok: true, text: REPORT_HANDED_TO_INDICATOR_TEXT }
    return { ok: false, text: reportErrorText(ended[0]?.error) }
  }
  const names = (list: readonly { name: string }[]) =>
    list.slice(0, 3).map((f) => f.name).join(', ') + (list.length > 3 ? ` and ${list.length - 3} more` : '')
  const parts = [`${done} of ${total} done.`]
  if (ended.length) {
    const reason = reportErrorText(ended[0].error)
    parts.push(`Did not finish: ${names(ended)}${reason === REPORT_ENDED_TEXT ? '.' : ` — ${reason}`}`)
  }
  if (still.length) parts.push(`Still building: ${names(still)} — it will download by itself when it's ready.`)
  return { ok: !ended.length, text: parts.join(' ') }
}
