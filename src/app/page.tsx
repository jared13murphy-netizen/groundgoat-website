import HomePage from '@/components/HomePage'
import { getPlanSwitch } from '@/lib/planSwitchServer'

// Follows the server's plan switches (CONTRACT §1, W2). Rendered on every
// request (not ISR: a regenerated page only refreshed AFTER a visit, so the
// first visitor after a flip saw old copy for minutes). The switch itself is
// read at most once a minute (lib/planSwitchServer), so copy is never more
// than 60 s behind a flip.
export const dynamic = 'force-dynamic'

export default async function Page() {
  const planSwitch = await getPlanSwitch()
  return <HomePage initialPlanSwitch={planSwitch} />
}
