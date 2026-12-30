// The server's plan switches for pages rendered on the server (home page,
// plan landing pages, terms). Those pages render on every request
// (`export const dynamic = 'force-dynamic'`), and this reads the switch at
// most once a minute per server process: a request that finds the last
// answer older than 60 s WAITS for a fresh one (no stale-while-revalidate),
// so even the first visitor after a flip sees copy no more than 60 s old.
// If the API cannot be reached the last good answer is used, else today's
// copy (switch OFF).
import { LEGACY_FIRM } from '@/config/pricing'
import { parsePricing, readPlanPrices, resolveSwitch, type PlanPriceMap, type PlanSwitch, type ParsedPricing } from '@/lib/planSwitch'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'
export const PLAN_SWITCH_MAX_AGE_MS = 60_000
const TIMEOUT_MS = 4000

type Answer = ParsedPricing & { planPrices: PlanPriceMap }
let memo: { at: number; value: Answer } | null = null
let inflight: Promise<Answer | null> | null = null

async function fetchPricing(): Promise<Answer | null> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(`${API_URL}/api/pricing`, { cache: 'no-store', signal: ctrl.signal })
    if (!res.ok) return null
    const body = await res.json()
    const parsed = parsePricing(body)
    return parsed && { ...parsed, planPrices: readPlanPrices(body.plans) }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

const resolve = (a: Answer | null): PlanSwitch => ({ ...resolveSwitch(a, LEGACY_FIRM), planPrices: a?.planPrices || {} })

export async function getPlanSwitch(): Promise<PlanSwitch> {
  if (memo && Date.now() - memo.at < PLAN_SWITCH_MAX_AGE_MS) return resolve(memo.value)
  if (!inflight) inflight = fetchPricing().finally(() => { inflight = null })
  const fresh = await inflight
  if (fresh) {
    memo = { at: Date.now(), value: fresh }
    return resolve(fresh)
  }
  return resolve(memo ? memo.value : null)
}
