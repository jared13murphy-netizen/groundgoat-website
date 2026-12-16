import type { Metadata } from 'next'
import PlanLanding from '@/components/PlanLanding'
import { planLandingContent } from '@/config/planLanding'
import { getPlanSwitch } from '@/lib/planSwitchServer'

// Landing page for this plan (owner 11/11): advertised directly, and
// where the homepage pricing card's button goes before signup. The words
// follow the server's plan switches (CONTRACT §1, W2): regenerated in the
// background at most every 60 seconds, so they are right within a minute
// of a switch flipping, with no deploy. (A literal: Next reads it at build.)
export const revalidate = 60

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
