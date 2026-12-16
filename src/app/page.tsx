import HomePage from '@/components/HomePage'
import { getPlanSwitch } from '@/lib/planSwitchServer'

// The pricing cards follow the server's plan switches (CONTRACT §1, W2): the
// page is regenerated in the background at most every 60 seconds, so the
// copy is right within a minute of a switch flipping, with no deploy.
// (Must be a literal: Next reads it at build time.)
export const revalidate = 60

export default async function Page() {
  const planSwitch = await getPlanSwitch()
  return <HomePage initialPlanSwitch={planSwitch} />
}
