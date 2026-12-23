// www.groundgoat.com/api/relay/<sign-in path> -> our server (12/23).
// The rules live in lib/authRelay (tested by node); this file only applies them.
import { NextRequest, NextResponse } from 'next/server'
import {
  relayTarget, relayRequestHeaders, relayResponseHeaders, RELAY_MAX_BODY, RELAY_TIMEOUT_MS,
} from '@/lib/authRelay'

export const dynamic = 'force-dynamic'
export const revalidate = 0
export const runtime = 'nodejs'

const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'https://api.groundgoat.com').replace(/\/+$/, '')

const plain = (status: number, detail: string) =>
  NextResponse.json({ detail }, { status, headers: { 'cache-control': 'no-store' } })

async function relay(req: NextRequest, ctx: { params: { path: string[] } }) {
  const target = relayTarget(ctx.params?.path, req.method)
  if (!target) return plain(404, 'Not found')

  let body: string | undefined
  if (req.method === 'POST') {
    const len = Number(req.headers.get('content-length') || '0')
    if (len > RELAY_MAX_BODY) return plain(413, 'Request too large')
    body = await req.text()
    if (body.length > RELAY_MAX_BODY) return plain(413, 'Request too large')
  }

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), RELAY_TIMEOUT_MS)
  try {
    const up = await fetch(`${API_URL}${target}${req.nextUrl.search}`, {
      method: req.method,
      headers: relayRequestHeaders(req.headers),
      body,
      cache: 'no-store',
      redirect: 'manual',
      credentials: 'omit',
      signal: ctrl.signal,
    })
    const text = await up.text()
    return new NextResponse(text, { status: up.status, headers: relayResponseHeaders(up.headers) })
  } catch {
    // No answer from our server either: a gateway answer, so the page's
    // lib/apiReach treats it as "no answer" and keeps trying the other route.
    return plain(504, 'No answer')
  } finally {
    clearTimeout(timer)
  }
}

export const GET = relay
export const POST = relay
