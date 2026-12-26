// A big download (a finished report PDF) on a slow connection (owner 12/26:
// many customers are rural — a 20 MB aerial PDF at 1 Mbps takes ~160 s).
//
//   - up to `firstByteMs` (120 s) for the answer to start (headers);
//   - then the body is read as a stream and given up ONLY when no bytes
//     arrive for `idleMs` (60 s) — the timer starts again on every chunk.
//     No ceiling on the total time while bytes keep arriving.
//   - asked once: the caller's own tries are the only ones.
//
// The answer comes back as an ordinary Response with the whole body already
// read, so callers keep calling .arrayBuffer() / .blob() / .json() on it.
// No body stream in this browser → the answer is handed back as it came
// (read the old way, no stall guard).
//
// Zero imports: runnable with `node src/lib/downloadStream.test.mts`.

export const DOWNLOAD_FIRST_BYTE_MS = 120_000
export const DOWNLOAD_IDLE_MS = 60_000

function timeoutError(what: string): Error {
  const e = new Error(`The download stopped: ${what}.`)
  e.name = 'TimeoutError'
  return e
}

/** p, or a rejection after `ms` with `onLate` run first. */
function within<T>(p: Promise<T>, ms: number, what: string, onLate: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => { onLate(); reject(timeoutError(what)) }, ms)
    p.then((v) => { clearTimeout(t); resolve(v) }, (e) => { clearTimeout(t); reject(e) })
  })
}

// Statuses a Response may not be rebuilt with a body for.
const NULL_BODY = new Set([101, 103, 204, 205, 304])

export async function fetchWithStallGuard(
  doFetch: (signal: AbortSignal) => Promise<Response>,
  opts: { firstByteMs?: number; idleMs?: number } = {},
): Promise<Response> {
  const firstByteMs = opts.firstByteMs ?? DOWNLOAD_FIRST_BYTE_MS
  const idleMs = opts.idleMs ?? DOWNLOAD_IDLE_MS
  const controller = new AbortController()
  const stop = () => controller.abort()
  const res = await within(doFetch(controller.signal), firstByteMs, 'no answer within 120 s', stop)
  if (!res.body || typeof res.body.getReader !== 'function' || NULL_BODY.has(res.status)) return res
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  for (;;) {
    const r = await within(reader.read(), idleMs, 'no data for 60 s', () => {
      stop()
      reader.cancel().catch(() => {})
    })
    if (r.done) break
    if (r.value) chunks.push(r.value)
  }
  return new Response(new Blob(chunks as BlobPart[]), { status: res.status, statusText: res.statusText, headers: res.headers })
}
