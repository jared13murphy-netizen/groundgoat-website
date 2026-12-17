import type { Metadata } from 'next'
import PlanLanding from '@/components/PlanLanding'
import { planLandingContent } from '@/config/planLanding'
import { getPlanSwitch } from '@/lib/planSwitchServer'

// Landing page for this plan (owner 11/11): advertised directly, and where
// the homepage pricing card's button goes before signup.
// Follows the server's plan switches (CONTRACT §1, W2). Rendered on every
// request (not ISR: a regenerated page only refreshed AFTER a visit, so the
// first visitor after a flip saw old copy for minutes). The switch itself is
// read at most once a minute (lib/planSwitchServer), so copy is never more
// than 60 s behind a flip.
export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const sw = await getPlanSwitch()
  const c = planLandingContent('premium_state', { nationwide: sw.nationwide, firmPerUser: sw.firm.perUser })
  return {
    title: c.pageTitle,
    description: c.metaDescription,
    openGraph: { title: c.pageTitle, description: c.metaDescription },
  }
}

export default async function Page() {
  const planSwitch = await getPlanSwitch()
  return <PlanLanding plan="premium_state" initialPlanSwitch={planSwitch} />
}
