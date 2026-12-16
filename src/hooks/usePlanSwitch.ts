'use client'
// The server's plan switches in a client component (lib/planSwitch). Reads
// GET /api/pricing (public, cached 60 s by the server's own header) once per
// page load for every component that asks; falls back to the last answer
// this browser saw, else OFF. A page that was rendered on the server passes
// what the server saw as `initial`, so the first paint already matches.
import { useEffect, useState } from 'react'
import { LEGACY_FIRM } from '@/config/pricing'
import { parsePricing, resolveSwitch, PRICING_CACHE_KEY, type ParsedPricing, type PlanSwitch } from '@/lib/planSwitch'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'
const FRESH_MS = 60_000

let memo: { at: number; value: ParsedPricing | null } | null = null
let inflight: Promise<ParsedPricing | null> | null = null

function readCache(): ParsedPricing | null {
  try {
    const raw = localStorage.getItem(PRICING_CACHE_KEY)
    return raw ? parsePricingCache(JSON.parse(raw)) : null
  } catch { return null }
}

function parsePricingCache(v: any): ParsedPricing | null {
  if (!v || typeof v !== 'object' || typeof v.nationwide !== 'boolean') return null
  return { nationwide: v.nationwide, firm: v.firm && typeof v.firm === 'object' ? v.firm : null, planLabels: v.planLabels && typeof v.planLabels === 'object' ? v.planLabels : {} }
}

/** One GET /api/pricing per minute per tab, shared by every caller. */
export function loadPricing(): Promise<ParsedPricing | null> {
  if (memo && Date.now() - memo.at < FRESH_MS) return Promise.resolve(memo.value)
  if (inflight) return inflight
  // 8 s cap: checkout buttons wait on this, so a hung request must not
  // hold them forever (falls back to the last answer, else switch OFF).
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null
  inflight = fetch(`${API_URL}/api/pricing`, ctrl ? { signal: ctrl.signal } : undefined)
    .then((r) => (r.ok ? r.json() : null))
    .then((body) => {
      const parsed = parsePricing(body)
      if (parsed) {
        memo = { at: Date.now(), value: parsed }
        try { localStorage.setItem(PRICING_CACHE_KEY, JSON.stringify(parsed)) } catch { /* private mode */ }
        return parsed
      }
      return readCache()
    })
    .catch(() => readCache())
    .finally(() => { inflight = null; if (timer) clearTimeout(timer) })
  return inflight
}

export const SWITCH_OFF: PlanSwitch = resolveSwitch(null, LEGACY_FIRM)

/** `ready` = the server (or, failing that, this browser's last answer) has
 *  been read. Screens that act on the switch (sign-up steps, the old
 *  /upgrade page) wait for it; copy just re-renders. */
export function usePlanSwitch(initial?: PlanSwitch | null): PlanSwitch & { ready: boolean } {
  const [state, setState] = useState<{ sw: PlanSwitch; ready: boolean }>(
    () => ({ sw: initial || SWITCH_OFF, ready: !!initial }),
  )
  useEffect(() => {
    let live = true
    if (!initial) {
      const cached = readCache()
      if (cached) setState({ sw: resolveSwitch(cached, LEGACY_FIRM), ready: false })
    }
    loadPricing().then((parsed) => {
      if (!live) return
      setState((prev) => ({ sw: parsed ? resolveSwitch(parsed, LEGACY_FIRM) : prev.sw, ready: true }))
    })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return { ...state.sw, ready: state.ready }
}
