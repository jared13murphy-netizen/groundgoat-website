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
  if (/try\s+(it\s+|this\s+|that\s+)?again|retry|build it again|again later/i.test(m)) return REPORT_ENDED_TEXT
  if (/^[A-Za-z_.]*(Error|Exception)\b|[A-Za-z_]\w*(Error|Exception)(:|\b(?= ))|Traceback|\bHTTP \d{3}\b|status \d{3}|\(\d{3}\)/.test(m)) return REPORT_ENDED_TEXT
  return m
}

/** Waits between the tries of a finished report's download. */
export const REPORT_DOWNLOAD_WAITS_MS = [2000, 5000] as const

/** A finished report's download, tried again by itself (REPORT_DOWNLOAD_WAITS_MS
 *  between tries) when it got no file: a thrown network error, a 5xx (the
 *  server says "still being fetched"), or an empty body. A 4xx is final (not
 *  this person's, not done). Safe to repeat: the server keeps the file until
 *  its sweep. Resolves the file, or null after the last try. */
export async function downloadWithRetry<T>(
  once: () => Promise<{ status: number; value: T | null }>,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise<void>((r) => setTimeout(r, ms)),
): Promise<T | null> {
  for (let n = 0; ; n++) {
    let final = false
    try {
      const got = await once()
      if (got.value != null && got.status < 400) return got.value
      final = got.status >= 400 && got.status < 500
    } catch { /* no answer: tried again below */ }
    if (final || n >= REPORT_DOWNLOAD_WAITS_MS.length) return null
    await sleep(REPORT_DOWNLOAD_WAITS_MS[n])
  }
}
