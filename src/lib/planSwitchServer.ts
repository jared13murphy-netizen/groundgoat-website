// The server's plan switches for pages rendered on the server (home page,
// plan landing pages, terms). These pages are regenerated in the background
// at most every 60 seconds (`export const revalidate = 60` on each page, plus
// the same window on this fetch), so the copy follows the switch within a
// minute of it flipping, with no deploy. If the API cannot be reached (for
// example during a build with no network) the page renders today's copy and
// tries again on the next regeneration.
import { LEGACY_FIRM } from '@/config/pricing'
import { parsePricing, resolveSwitch, type PlanSwitch } from '@/lib/planSwitch'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'
export const PLAN_SWITCH_REVALIDATE = 60
const TIMEOUT_MS = 4000

export async function getPlanSwitch(): Promise<PlanSwitch> {
  try {
    const res = await Promise.race([
      fetch(`${API_URL}/api/pricing`, { next: { revalidate: PLAN_SWITCH_REVALIDATE } }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), TIMEOUT_MS)),
    ])
    if (!res || !res.ok) return resolveSwitch(null, LEGACY_FIRM)
    return resolveSwitch(parsePricing(await res.json()), LEGACY_FIRM)
  } catch {
    return resolveSwitch(null, LEGACY_FIRM)
  }
}
