// www.groundgoat.com/api/relay/<path> -> our server (12/23).
// The rules live in lib/authRelay (tested by node); this file only applies them.
import { NextRequest, NextResponse } from 'next/server'
import {
  relayUpstream, relaySegments, relayLimits, relayRequestHeaders, relayResponseHeaders, relayLocation,
  relayEnter, relayLeave, type RelayGate, type RelayKind,
} from '@/lib/authRelay'

export const dynamic = 'force-dynamic'
export const revalidate = 0
export const runtime = 'nodejs'

const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'https://api.groundgoat.com').replace(/\/+$/, '')

/** No answer may still be streaming after this long (a wedged connection). */
const RELAY_MAX_STREAM_MS = 10 * 60 * 1000

// One count per server process: how many relayed requests are in flight.
const gate: RelayGate = ((globalThis as any).__ggRelayGate ||= { total: 0, uploads: 0 })

const plain = (status: number, detail: string, extra?: Record<string, string>) =>
  NextResponse.json({ detail }, { status, headers: { 'cache-control': 'no-store', 'x-gg-relay': String(status), ...extra } })

/** Hand the answer's bytes on as they arrive; `done` runs exactly once, when
 *  the answer ends, fails, or the browser stops listening. */
function passOn(body: ReadableStream<Uint8Array>, done: () => void): ReadableStream<Uint8Array> {
  const reader = body.getReader()
  let finished = false
  const end = () => { if (!finished) { finished = true; done() } }
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done: d, value } = await reader.read()
        if (d) { end(); controller.close() } else controller.enqueue(value)
      } catch (e) { end(); controller.error(e) }
    },
    cancel(reason) { end(); return reader.cancel(reason).catch(() => {}) },
  })
}

async function relay(req: NextRequest) {
  const upstream = relayUpstream(relaySegments(new URL(req.url).pathname) ?? undefined, req.method)
  if (!upstream) return plain(404, 'Not found')
  // The address is fixed here: nothing in the request chooses it.
  const base = API_URL
  const target = upstream.path
  const limits = relayLimits(target, req.method, req.headers.get('content-type'), req.headers.get('content-length'))
  const kind: RelayKind = limits.kind

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  if (hasBody && Number(req.headers.get('content-length') || '0') > limits.maxBody) {
    return plain(413, 'Request too large')
  }
  if (!relayEnter(gate, kind)) return plain(503, 'Busy', { 'retry-after': '2' })

  let left = false
  const leave = () => { if (!left) { left = true; relayLeave(gate, kind) } }
  const ctrl = new AbortController()
  const onGone = () => ctrl.abort()
  let timer: ReturnType<typeof setTimeout> | null = null
  const finish = () => {
    leave()
    if (timer) clearTimeout(timer)
    req.signal.removeEventListener('abort', onGone)
  }
  try {
    let body: ArrayBuffer | undefined
    if (hasBody) {
      body = await req.arrayBuffer()
      if (body.byteLength > limits.maxBody) { finish(); return plain(413, 'Request too large') }
      if (!body.byteLength) body = undefined
    }
    // The browser gave up (closed the page, its own time limit): stop asking our server too.
    if (req.signal.aborted) ctrl.abort()
    else req.signal.addEventListener('abort', onGone)
    timer = setTimeout(() => ctrl.abort(), limits.timeoutMs)
    const up = await fetch(`${base}${target}${req.nextUrl.search}`, {
      method: req.method,
      headers: relayRequestHeaders(req.headers),
      body,
      cache: 'no-store',
      redirect: 'manual',
      credentials: 'omit',
      signal: ctrl.signal,
    })
    clearTimeout(timer)
    timer = setTimeout(() => ctrl.abort(), RELAY_MAX_STREAM_MS)

    const headers = relayResponseHeaders(up.headers, kind, up.status)
    if (up.status >= 300 && up.status < 400) {
      const loc = relayLocation(up.headers.get('location'), API_URL)
      if (loc) headers['location'] = loc
    }
    const empty = req.method === 'HEAD' || up.status === 204 || up.status === 205 || up.status === 304 || !up.body
    if (empty) {
      try { await up.body?.cancel() } catch { /* nothing to stop */ }
      finish()
      return new NextResponse(null, { status: up.status, headers })
    }
    return new NextResponse(passOn(up.body as ReadableStream<Uint8Array>, finish), { status: up.status, headers })
  } catch {
    finish()
    // No answer from our server either: a gateway answer, so the page
    // (lib/apiReach, lib/apiRoute) treats it as "no answer" and asks again.
    return plain(504, 'No answer')
  }
}

export const GET = relay
export const HEAD = relay
export const POST = relay
export const PUT = relay
export const PATCH = relay
export const DELETE = relay
