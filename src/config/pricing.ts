// Canonical Ground Goat pricing. Single source of truth for the website.
// Mirrors the backend list (plan_pricing.py, GET /api/pricing).
//
// Owner 2026-11-06: Basic and Premium are billed MONTHLY or
// ANNUALLY (the person chooses) — a first-state price plus each additional
// state at 50% of it, 1-5 states. The same prices are charged in the app
// (Apple), so every total is an App Store price point (hence the .99s).
// Basic annual = 12 x monthly; Premium annual is ~17% below 12 x monthly.
// 30 days free on every plan (owner 11/11: never call it a "trial"). Management Firm is unchanged (annual).
//
// Names are constant (CONTRACT I5): Basic, Premium, Management Firm. Coverage
// and price wording follow the server's switches (lib/planSwitch): with
// nationwide plans ON, Basic and Premium cover every state at the
// first-state price; with firm per-user pricing ON, firm prices come from
// GET /api/pricing.

import type { FirmLegacy } from '@/lib/planSwitch'

export type BillingCycle = 'monthly' | 'annual'

export const MAX_STATES = 5

// What the 30-day free period is called everywhere a customer reads it
// (owner 11/11: "30 Days Free", never "trial").
export const FREE_LABEL = '30 Days Free'

export const PRICING = {
  basic_state: {
    name: 'Basic',
    // first state / each additional state
    monthly: { first: 4.99, additional: 2.5 },
    annual: { first: 59.99, additional: 30 },
    description: 'For active land investors',
    features: [
      'Full state coverage (all counties)',
      'Upcoming land sale alerts',
      'Sale results access',
      'Historical data access',
      'Priority notifications',
      'Mobile app access',
      'Goat Search — AI land search in plain English',
      'Current local grain bids',
      'See all the land a person owns',
    ],
    trialDays: 30,
    trialLabel: '30 Days Free',
  },
  premium_state: {
    name: 'Premium',
    monthly: { first: 39.99, additional: 20 },
    annual: { first: 399.99, additional: 200 },
    description: 'For data-driven land professionals',
    features: [
      'Everything in Basic',
      'Goat Search — AI land search in plain English',
      'Interactive map with soil & elevation data',
      'Comparable sales reports',
      'Advanced land analytics',
      'Current local grain bids',
      'See all the land a person owns',
    ],
    trialDays: 30,
    trialLabel: '30 Days Free',
  },
  firm: {
    name: 'Management Firm',
    annualBase: 2400,
    annualPerAdditionalUser: 119.88, // $9.99/mo, billed annually
    includedUsers: 3,
    maxUsers: 10,
    description: 'For teams and professionals',
    features: [
      'Unlimited states & counties',
      'Goat Search — AI land search in plain English',
      'Up to 3 team members included',
      'Desktop access with advanced maps',
      'County & township analytics',
      'Comparable sales reports',
      'Priority support',
      'Current local grain bids',
      'See all the land a person owns',
    ],
    trialDays: 30,
    trialLabel: '30 Days Free',
  },
} as const

export type PlanKey = keyof typeof PRICING

// Today's Management Firm price, used when the server's GET /api/pricing has
// not answered (lib/planSwitch). With the server's per-user switch ON the
// prices come from the server instead (CONTRACT §2.1, §7).
export const LEGACY_FIRM: FirmLegacy = {
  perUser: false,
  annualBase: PRICING.firm.annualBase,
  annualPerAdditionalUser: PRICING.firm.annualPerAdditionalUser,
  includedUsers: PRICING.firm.includedUsers,
  maxUsers: PRICING.firm.maxUsers,
  trialDays: PRICING.firm.trialDays,
}

/** A plan's feature list with the coverage and team-size lines that follow
 *  the server's switches (lib/planSwitch): every state when nationwide plans
 *  are ON, no user limit when firm per-user pricing is ON. */
export function planFeatures(plan: PlanKey, nationwide: boolean, firmPerUser: boolean): string[] {
  const features: readonly string[] = PRICING[plan]?.features || []
  return features.map((f: string) => {
    if (nationwide && f === 'Full state coverage (all counties)') return 'Every U.S. state, every county'
    if (firmPerUser && f === 'Up to 3 team members included') return 'As many team members as you need'
    return f
  })
}

export const SALES_CONTACT_EMAIL = 'info@groundgoat.com'

export type StatePlanKey = 'basic_state' | 'premium_state'

// Whole price per cycle for this many states: first state + each additional.
export function planTotal(plan: StatePlanKey, cycle: BillingCycle, states: number): number {
  // Guarded: never index the table with an unchecked value.
  const p = PRICING[plan]?.[cycle]
  if (!p || !(states >= 1)) return 0
  return Math.round((p.first + p.additional * (states - 1)) * 100) / 100
}

// Price of one more state on top of what the person already has.
export function additionalStatePrice(plan: StatePlanKey, cycle: BillingCycle): number {
  return PRICING[plan]?.[cycle]?.additional ?? 0
}

export function cycleUnit(cycle: BillingCycle): string {
  return cycle === 'monthly' ? 'mo' : 'yr'
}

// Format a number as a price string, trimming the cents when whole.
export function formatPrice(amount: number | null | undefined): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return '—'
  return Number.isInteger(amount) ? amount.toLocaleString('en-US') : amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
