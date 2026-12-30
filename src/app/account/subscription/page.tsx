'use client'

import { appOrigin } from '@/lib/appOrigin'
import { funnelEvent } from '@/lib/funnelEvent'
import { useState, useEffect, useRef } from 'react'
import { cancelWarning, needsTrialWarning, trialCancelNotice } from '@/lib/trialCancel'
import { PROMISE_BROKEN_TEXT, continuesText, fetchTrialResume, promiseBroken, readTrialEligible, runsUntilText, trialCopy, type TrialResume } from '@/lib/trialCopy'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { askAgainIfBusy, askAgainIfGateway, isStopped, keepTrying, noAnswer, sendCheckout, sendOnce, LOST_ANSWER_PLAN, STILL_CONNECTING, WAITING_FOR_CONNECTION } from '@/lib/keepTrying'
import { isNationwideRow } from '@/lib/userPlanNote'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Loader2, CreditCard, Calendar, AlertTriangle, CheckCircle, Crown, MapPin, Plus, ExternalLink, Building2, ChevronDown, ArrowUpCircle, Minus, Tag } from 'lucide-react'
import { parseApiError } from '@/lib/parseApiError'
import { NO_ANSWER_ERROR_MESSAGE } from '@/lib/paymentError'
import { PRICING, MAX_STATES, formatPrice, planTotal, cycleUnit, type BillingCycle } from '@/config/pricing'
import {
  addStateMode, newPlanTier, newPlanStates, isCardBilled, showsManageBilling, isGrantedOnly, addStateRefusal,
  NATIONWIDE_INCLUDED_MESSAGE,
} from '@/lib/addStateMode'
import { homeStateCode } from '@/lib/homeState'
import { isNationwidePlan } from '@/lib/stateAccess'
import { usePlanSwitch } from '@/hooks/usePlanSwitch'
import PopupCancel from '@/components/PopupCancel'
import { billDate } from '@/lib/billDate'
import { nextChargeLine, type NextPayment } from '@/lib/manageUsersFilters'
import { freeTier, freeAccountLine } from '@/lib/freeAccount'
import { rowPrice, rowsTotals } from '@/lib/billedPrice'
import { readQuoteChanged, quoteIsStale, quoteTsField } from '@/lib/quoteChanged'
import DialogKeys from '@/components/DialogKeys'
import { shownValue } from '@/lib/missingValue'
import { CONFIRM_ARM_MS, confirmArmed } from '@/lib/confirmArm'
import { safeStorage } from '@/lib/safeStorage'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

interface Subscription {
  id: string
  subscription_type: string
  state: string
  county: string | null
  status: string
  is_primary: boolean
  monthly_price: number
  /** What the row bills after its coupon (round two 12/16); list_price = before. */
  billed_price?: number | null
  list_price?: number | null
  billing_cycle: string
  current_period_end: string | null
  cancelled_at: string | null
  stripe_subscription_id: string | null
  payment_platform: string | null
  trial_end: string | null
  trial_days_remaining: number | null
}

// Add State / Upgrade wait on Stripe (charge + subscription changes, 3-8 s
// measured 11/12). The 20 s default could abort a slow-but-successful
// payment and show an error after the card was charged; give them 60 s.
const PAYMENT_TIMEOUT_MS = 60_000

interface SubscriptionData {
  unlimited: boolean
  areas: Subscription[]
  manual_access?: boolean
  /** The plan covers every U.S. state (server nationwide switch ON,
   *  CONTRACT §2.4). Missing on an older server = false. */
  nationwide?: boolean
  /** Free account (owner 12/17): 'basic_state' | 'premium_state', else absent. */
  free_account?: string | null
  /** Exactly what will be charged next (owner 12/21): Stripe's upcoming
   *  invoice or Apple's renewal price — the same server reading as the app
   *  and the admin screens. Missing on an older server. */
  next_payment?: NextPayment | null
  /** A cancelled firm plan that is still on: the server's sentence (12/28). */
  plan_end_text?: string
}

// The one self-serve way this account reaches Premium (owner 11/30: every
// Basic user upgrades by themselves, never "email us"). From the server's
// GET /api/subscriptions/premium-upgrade (backend premium_upgrade.py).
interface UpgradeRoute {
  path: 'already_premium' | 'upgrade_plan' | 'card_checkout' | 'apple_device' | 'choose_plan'
  states: string[]
  billing_cycle: string
  apple_billed: boolean
  apple_renewal_off: boolean
  apple_access_until: string | null
  reason: string | null
  apple_cancel_url?: string
}

// Apple's own page for managing or cancelling an App Store subscription with
// no Apple device — named by Apple Support, "Cancel a subscription from
// Apple" (https://support.apple.com/en-us/118428), for the web and Android.
const APPLE_CANCEL_URL = 'https://account.apple.com/account/manage/section/subscriptions'
const APPLE_CANCEL_HELP_URL = 'https://support.apple.com/en-us/118428'

interface PromoValidation {
  valid: boolean
  code: string
  discount_type?: string
  discount_value?: number
  description?: string
  error?: string
}

// Valid US states
const VALID_STATES = [
  'Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut',
  'Delaware', 'Florida', 'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa',
  'Kansas', 'Kentucky', 'Louisiana', 'Maine', 'Maryland', 'Massachusetts', 'Michigan',
  'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada', 'New Hampshire',
  'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio',
  'Oklahoma', 'Oregon', 'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota',
  'Tennessee', 'Texas', 'Utah', 'Vermont', 'Virginia', 'Washington', 'West Virginia',
  'Wisconsin', 'Wyoming'
]

// State name to abbreviation
const STATE_TO_ABBR: Record<string, string> = {
  'Alabama': 'AL', 'Alaska': 'AK', 'Arizona': 'AZ', 'Arkansas': 'AR', 'California': 'CA',
  'Colorado': 'CO', 'Connecticut': 'CT', 'Delaware': 'DE', 'Florida': 'FL', 'Georgia': 'GA',
  'Hawaii': 'HI', 'Idaho': 'ID', 'Illinois': 'IL', 'Indiana': 'IN', 'Iowa': 'IA',
  'Kansas': 'KS', 'Kentucky': 'KY', 'Louisiana': 'LA', 'Maine': 'ME', 'Maryland': 'MD',
  'Massachusetts': 'MA', 'Michigan': 'MI', 'Minnesota': 'MN', 'Mississippi': 'MS', 'Missouri': 'MO',
  'Montana': 'MT', 'Nebraska': 'NE', 'Nevada': 'NV', 'New Hampshire': 'NH', 'New Jersey': 'NJ',
  'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC', 'North Dakota': 'ND', 'Ohio': 'OH',
  'Oklahoma': 'OK', 'Oregon': 'OR', 'Pennsylvania': 'PA', 'Rhode Island': 'RI', 'South Carolina': 'SC',
  'South Dakota': 'SD', 'Tennessee': 'TN', 'Texas': 'TX', 'Utah': 'UT', 'Vermont': 'VT',
  'Virginia': 'VA', 'Washington': 'WA', 'West Virginia': 'WV', 'Wisconsin': 'WI', 'Wyoming': 'WY'
}

const ABBR_TO_STATE: Record<string, string> = Object.fromEntries(
  Object.entries(STATE_TO_ABBR).map(([k, v]) => [v, k])
)

export default function SubscriptionPage() {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [subscriptionData, setSubscriptionData] = useState<SubscriptionData | null>(null)
  const [error, setError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [user, setUser] = useState<any>(null)

  // Add state modal
  const [showAddModal, setShowAddModal] = useState(false)
  const [availableStates, setAvailableStates] = useState<string[]>([])
  const [selectedState, setSelectedState] = useState('')
  const [showStateDropdown, setShowStateDropdown] = useState(false)
  const [loadingStates, setLoadingStates] = useState(false)
  const [addingState, setAddingState] = useState(false)
  // Add a State answered "no card plan to add to" (409 code new_card_plan):
  // show the one-card-plan-for-every-state checkout instead.
  const [forceNewPlan, setForceNewPlan] = useState(false)
  const [addStateStep, setAddStateStep] = useState<'select' | 'confirm'>('select')

  // Promo code
  const [promoCode, setPromoCode] = useState('')
  const [promoValidation, setPromoValidation] = useState<PromoValidation | null>(null)
  const [validatingPromo, setValidatingPromo] = useState(false)

  // Remove state
  const [showRemoveConfirm, setShowRemoveConfirm] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)
  // Owner 12/26: the red confirm ignores clicks for its first second, so the
  // second click of a double-click on "Cancel" can never cancel the plan.
  const [removeOpenedAt, setRemoveOpenedAt] = useState<number | null>(null)
  const [removeArmed, setRemoveArmed] = useState(false)
  useEffect(() => {
    setRemoveArmed(false)
    if (!showRemoveConfirm || removeOpenedAt == null) return
    const t = setTimeout(() => setRemoveArmed(true), CONFIRM_ARM_MS)
    return () => clearTimeout(t)
  }, [showRemoveConfirm, removeOpenedAt])

  // Upgrade plan
  const [showUpgradeConfirm, setShowUpgradeConfirm] = useState(false)
  // Owner 10/1: an upgrade keeps the original subscription date. The server
  // prices today's charge (premium to the next anniversary minus unused credit).
  const [upgradePreview, setUpgradePreview] = useState<{ charged_today: number; credit_for_unused: number; premium_until_renewal: number; renews_on: string; renews_on_iso?: string; annual_total: number; renewal_total?: number; list_renewal_total?: number; quote_ts?: number | null; states?: number } | null>(null)
  // When the preview arrived (device clock): an old one is asked again
  // before the upgrade is confirmed (lib/quoteChanged).
  const [upgradePreviewAt, setUpgradePreviewAt] = useState(0)
  const [upgradeNotice, setUpgradeNotice] = useState('')
  // One source for the Premium price on this page (Upgrade box AND the
  // confirmation): the server's preview, which prices exactly what the
  // upgrade bills (one unit once the nationwide switch is on, else every
  // state on the plan). Fetched as soon as a card-billed Basic plan is
  // shown, refreshed when the confirmation opens.
  const previewWanted = !!subscriptionData?.areas?.some(sub =>
    sub.subscription_type === 'basic_state' && sub.payment_platform !== 'apple' &&
    ['active', 'trialing', 'past_due'].includes(String(sub.status || '')))
  useEffect(() => {
    if (!previewWanted && !showUpgradeConfirm) return
    let cancelled = false
    fetchWithAuth(`${API_URL}/api/subscriptions/upgrade-preview?target_type=premium_state`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!cancelled) { setUpgradePreview(d && typeof d === 'object' ? d : null); setUpgradePreviewAt(Date.now()) } })
      .catch(() => { if (!cancelled) setUpgradePreview(null) })
    return () => { cancelled = true }
  }, [previewWanted, showUpgradeConfirm])
  const [upgrading, setUpgrading] = useState(false)

  // Reactivate (undo pending cancellation)
  const [reactivating, setReactivating] = useState(false)

  // Self-serve Premium by card (owner 11/30): granted Basic, Apple Basic
  // with renewal off, and ended plans buy Premium through Stripe.
  const [upgradeRoute, setUpgradeRoute] = useState<UpgradeRoute | null>(null)
  const [showPremiumCheckout, setShowPremiumCheckout] = useState(false)
  const [startingCheckout, setStartingCheckout] = useState(false)
  const [showNoIphoneSteps, setShowNoIphoneSteps] = useState(false)
  // The server's public switch (CONTRACT §1): what a NEW Premium plan bought
  // here covers. A subscriber's own plan is read from the server's answer
  // about them (areas.nationwide / me.nationwide_plan), see `nationwide`.
  const planSwitch = usePlanSwitch()

  useEffect(() => {
    const token = safeStorage.get('auth_token')
    if (!token) {
      router.push('/signin')
      return
    }
    const cachedUser = safeStorage.get('user')
    if (cachedUser) {
      setUser(JSON.parse(cachedUser))
    }
    fetchSubscriptions(token)
  }, [router])

  const canManageSubscription = () => {
    if (!user) return false
    return ['groundgoat_admin', 'groundgoat_sales', 'firm_admin', 'individual'].includes(user.account_type)
  }

  const isFirmMember = () => user?.account_type === 'firm_user'

  // Owner 11/12: an account Ground Goat upgraded by hand is treated like
  // staff — never offered Add a State or Upgrade (the API refuses both too).
  const canBuyMore = () => canManageSubscription() && !subscriptionData?.manual_access

  // Still on this page: a wait for the connection never acts after leaving.
  const onPage = useRef(true)
  useEffect(() => { onPage.current = true; return () => { onPage.current = false } }, [])
  const heldUntilOnline = { alive: () => onPage.current, onWaiting: (_n: number, offline: boolean) => setError(offline ? WAITING_FOR_CONNECTION : STILL_CONNECTING) }

  /** A charge or plan change is never sent twice. When its answer is lost,
   *  read the plan again: say it worked if it did, else what happened. */
  const afterLostAnswer = async (token: string, landed: (d: SubscriptionData) => boolean, done: () => void) => {
    const now = await fetchSubscriptions(token)
    if (now && landed(now)) { setError(''); done(); setTimeout(() => setSuccessMessage(''), 5000) }
    else setError(LOST_ANSWER_PLAN)
  }

  const fetchSubscriptions = async (token: string): Promise<SubscriptionData | null> => {
    try {
      const response = await fetch(`${API_URL}/api/subscriptions/areas`, {
        headers: { 'Authorization': `Bearer ${token}` }
      })
      if (!response.ok) {
        if (response.status === 401) { router.push('/signin'); return null }
        throw new Error('Your plan did not open. Email info@groundgoat.com and we will help.')
      }
      const data = await response.json()
      setSubscriptionData(data)
      // Free account (owner 12/17): /me has its end date (null = none).
      if (data?.free_account) {
        try {
          const me = await fetch(`${API_URL}/api/auth/me`, { headers: { 'Authorization': `Bearer ${token}` } })
          if (me.ok) setUser(await me.json())
        } catch { /* the page still reads plainly without the date */ }
      }
      // How this person upgrades to Premium. Best effort: without it the
      // page behaves exactly as before.
      try {
        const r = await fetch(`${API_URL}/api/subscriptions/premium-upgrade`, {
          headers: { 'Authorization': `Bearer ${token}` }
        })
        setUpgradeRoute(r.ok ? await r.json() : null)
      } catch {
        setUpgradeRoute(null)
      }
      return data
    } catch (err: any) {
      setError(err.message || 'Your plan did not open.')
      return null
    } finally {
      setLoading(false)
    }
  }

  const fetchAvailableStates = async () => {
    setLoadingStates(true)
    try {
      const response = await fetch(`${API_URL}/api/subscriptions/available-states`)
      if (response.ok) {
        const data = await response.json()
        let states: string[] = []
        if (Array.isArray(data)) {
          states = data
            .map((item: any) => typeof item === 'string' ? item : item.state)
            .filter((s: string) => VALID_STATES.includes(s))
            .sort()
        }
        setAvailableStates(states.length > 0 ? states : VALID_STATES)
      }
    } catch {
      setAvailableStates(VALID_STATES)
    } finally {
      setLoadingStates(false)
    }
  }

  const validatePromoCode = async () => {
    if (!promoCode.trim()) return
    setValidatingPromo(true)
    setPromoValidation(null)
    try {
      const subType = activeSubscriptions[0]?.subscription_type || 'basic_state'
      // Only looks the code up, so asking again is harmless.
      const response = await keepTrying(async () => askAgainIfBusy(await fetch(`${API_URL}/api/promo-codes/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: promoCode.trim().toUpperCase(),
          subscription_type: subType,
        })
      })), { alive: () => onPage.current })
      const data = await response.json()
      setPromoValidation(data)
    } catch (err) {
      if (isStopped(err)) return
      setPromoValidation({ valid: false, code: promoCode, error: 'This code was not checked, so it is not applied.' })
    } finally {
      setValidatingPromo(false)
    }
  }

  // Step 1: user clicks "Add State" → move to confirmation step
  const proceedToConfirm = () => {
    if (!selectedState) { setError('Please select a state'); return }
    setError('')
    setAddStateStep('confirm')
  }

  // Step 2: user clicks "Confirm" → actually charge the card and add the state
  const handleAddState = async () => {
    if (!selectedState) { setError('Please select a state'); return }
    const token = safeStorage.get('auth_token')
    if (!token) { router.push('/signin'); return }

    setAddingState(true)
    setError('')

    try {
      const stateAbbr = STATE_TO_ABBR[selectedState] || selectedState
      const response = await sendOnce(() => fetchWithAuth(`${API_URL}/api/subscriptions/add-state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          state: stateAbbr,
          promo_code: promoValidation?.valid ? promoCode.trim().toUpperCase() : null,
        })
      }, PAYMENT_TIMEOUT_MS), heldUntilOnline)
      setError('')

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        // Sandbox 12/1: never a raw code. No card plan behind the account
        // (e.g. a plan Ground Goat set up): the server hands back
        // code new_card_plan, and this modal switches to the one card plan
        // for every state (its price shows before anything is paid).
        const refusal = addStateRefusal(data, parseApiError(data, 'Could not add the state. Nothing was charged.'))
        if (refusal.nationwideIncluded) {
          // The plan already has every state (CONTRACT §2.6): say so and
          // show the plan as it is now. Nothing was charged.
          setShowAddModal(false)
          setAddStateStep('select')
          setSelectedState('')
          setSuccessMessage(refusal.message)
          await fetchSubscriptions(token)
          return
        }
        if (refusal.switchToNewPlan) setForceNewPlan(true)
        throw new Error(refusal.message)
      }

      const data = await response.json()
      setSuccessMessage(data.message || `Added ${selectedState} to your subscription.`)
      setShowAddModal(false)
      setSelectedState('')
      setPromoCode('')
      setPromoValidation(null)
      setAddStateStep('select')
      await fetchSubscriptions(token)
      setTimeout(() => setSuccessMessage(''), 5000)
    } catch (err: any) {
      if (isStopped(err)) return
      if (noAnswer(err)) {
        const abbr = STATE_TO_ABBR[selectedState] || selectedState
        await afterLostAnswer(token, (d) => (d.areas || []).some((a: any) => a.state === abbr && (a.status === 'active' || a.status === 'trialing')), () => {
          setSuccessMessage(`Added ${selectedState} to your subscription.`)
          setShowAddModal(false)
          setSelectedState('')
          setPromoCode('')
          setPromoValidation(null)
          setAddStateStep('select')
        })
        return
      }
      setError(err.message || 'The state was not added.')
    } finally {
      setAddingState(false)
    }
  }

  // Price math for the confirm step
  const computeDiscountedPrice = (base: number): { discountAmount: number; newPrice: number } => {
    if (!promoValidation?.valid || !promoValidation.discount_type || promoValidation.discount_value === undefined) {
      return { discountAmount: 0, newPrice: base }
    }
    if (promoValidation.discount_type === 'percentage') {
      const discountAmount = base * (promoValidation.discount_value / 100)
      return { discountAmount, newPrice: Math.max(0, base - discountAmount) }
    }
    // fixed amount
    return { discountAmount: Math.min(base, promoValidation.discount_value), newPrice: Math.max(0, base - promoValidation.discount_value) }
  }

  const handleRemoveState = async (subscriptionId: string) => {
    const token = safeStorage.get('auth_token')
    if (!token) { router.push('/signin'); return }

    setRemovingId(subscriptionId)
    setError('')

    try {
      const response = await sendOnce(() => fetchWithAuth(`${API_URL}/api/subscriptions/remove-state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription_id: subscriptionId })
      }), heldUntilOnline)
      setError('')

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw new Error(parseApiError(data, 'The state was not removed.'))
      }

      const data = await response.json()
      setSuccessMessage(data.message || 'State removed from your subscription.')
      setShowRemoveConfirm(null)
      await fetchSubscriptions(token)
      setTimeout(() => setSuccessMessage(''), 5000)
    } catch (err: any) {
      if (isStopped(err)) return
      if (noAnswer(err)) {
        await afterLostAnswer(token, (d) => !(d.areas || []).some((a: any) => a.id === subscriptionId && (a.status === 'active' || a.status === 'trialing')), () => {
          setSuccessMessage('State removed from your subscription.')
          setShowRemoveConfirm(null)
        })
        return
      }
      setError(err.message || 'The state was not removed.')
    } finally {
      setRemovingId(null)
    }
  }

  // Buy Premium by card for the route's states (owner 11/30). The
  // server lets a granted Basic row, or an Apple Basic plan whose renewal is
  // already off, be taken over by the paid Premium plan (the old row is
  // retired when the payment completes); a renewing Apple plan is never
  // offered this (it would bill twice).
  // Free days left after an ended plan (owner 12/27): read when the box opens.
  const [premiumResume, setPremiumResume] = useState<TrialResume | null>(null)
  const [premiumTrialUsed, setPremiumTrialUsed] = useState(false)
  useEffect(() => {
    const token = safeStorage.get('auth_token')
    if (!showPremiumCheckout || !token) return
    let live = true
    Promise.all([
      fetchTrialResume(API_URL, token),
      fetch(`${API_URL}/api/auth/me`, { headers: { 'Authorization': `Bearer ${token}` } }).then(r => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([r, me]) => { if (live) { setPremiumResume(r); setPremiumTrialUsed(readTrialEligible(me) === false) } })
    return () => { live = false }
  }, [showPremiumCheckout])
  const handlePremiumCheckout = async () => {
    // Switch ON (CONTRACT §2.5): one plan for every state, sent with the home
    // state (the server uses the profile's home state first).
    const sellNationwide = planSwitch.nationwide || subscriptionData?.nationwide === true || isNationwidePlan(user)
    const home = homeStateCode(user?.home_state)
    const states = sellNationwide
      ? [home || (upgradeRoute?.states || [])[0]].filter(Boolean) as string[]
      : upgradeRoute?.states || []
    if (!states.length) { router.push('/signup?step=2'); return }
    setStartingCheckout(true)
    setError('')
    try {
      const response = await sendCheckout((once) => fetchWithAuth(`${API_URL}/api/subscriptions/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...once },
        body: JSON.stringify({
          subscription_type: 'premium_state',
          state: states[0],
          additional_areas: sellNationwide ? [] : states.slice(1).map((st) => ({ state: st })),
          billing_cycle: upgradeRoute?.billing_cycle === 'monthly' ? 'monthly' : 'annual',
          is_upgrade: true,
          app_origin: appOrigin(),  // a tab the app opened: Stripe returns to the way back (12/20)
        }),
      }, PAYMENT_TIMEOUT_MS), heldUntilOnline)
      setError('')
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data?.checkout_url) {
        throw new Error(parseApiError(data, 'Checkout did not open.'))
      }
      if (promiseBroken(premiumResume, data)) {
        setPremiumResume(null)
        throw new Error(PROMISE_BROKEN_TEXT)
      }
      funnelEvent(API_URL, 'stripe_redirect_started', { detail: 'subscription page' })
      window.location.assign(data.checkout_url)
    } catch (err: any) {
      if (isStopped(err)) return
      setError(noAnswer(err) ? NO_ANSWER_ERROR_MESSAGE : err.message || 'Checkout did not open.')
      setStartingCheckout(false)
    }
  }

  // Add a State for a plan Ground Goat set up, or an Apple plan whose renewal
  // is already off (owner 12/1, ruling 10: "No one should ever contact us to
  // subscribe"): ONE card plan for every state plus the new one. The server
  // retires the old rows when it is paid (stripe_service
  // handle_checkout_completed) and refuses anything that leaves a state out.
  const handleNewPlanCheckout = async () => {
    if (!selectedState) { setError('Please select a state'); return }
    const areas = subscriptionData?.areas || []
    const states = newPlanStates(areas, STATE_TO_ABBR[selectedState] || selectedState)
    setAddingState(true)
    setError('')
    try {
      const response = await sendCheckout((once) => fetchWithAuth(`${API_URL}/api/subscriptions/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...once },
        body: JSON.stringify({
          subscription_type: newPlanTier(areas),
          state: states[0],
          additional_areas: states.slice(1).map((st) => ({ state: st })),
          billing_cycle: areas.find((a: any) => a.status === 'active' || a.status === 'trialing')?.billing_cycle === 'monthly' ? 'monthly' : 'annual',
          is_upgrade: true,
          app_origin: appOrigin(),  // a tab the app opened: Stripe returns to the way back (12/20)
        }),
      }, PAYMENT_TIMEOUT_MS), heldUntilOnline)
      setError('')
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data?.checkout_url) {
        throw new Error(parseApiError(data, 'Checkout did not open.'))
      }
      funnelEvent(API_URL, 'stripe_redirect_started', { detail: 'subscription page' })
      window.location.assign(data.checkout_url)
    } catch (err: any) {
      if (isStopped(err)) return
      setError(noAnswer(err) ? NO_ANSWER_ERROR_MESSAGE : err.message || 'Checkout did not open.')
      setAddingState(false)
    }
  }

  const refreshUpgradePreview = async () => {
    try {
      const r = await fetchWithAuth(`${API_URL}/api/subscriptions/upgrade-preview?target_type=premium_state`)
      const d = r.ok ? await r.json() : null
      const v = d && typeof d === 'object' ? d : null
      setUpgradePreview(v)
      setUpgradePreviewAt(Date.now())
      return v
    } catch {
      setUpgradePreview(null)
      return null
    }
  }

  const handleUpgradePlan = async () => {
    const token = safeStorage.get('auth_token')
    if (!token) { router.push('/signin'); return }

    setUpgrading(true)
    setError('')

    // The person only ever confirms a charge that is on screen and fresh:
    // a missing or old preview is asked again and shown first.
    if (!trialingSub && (!upgradePreview || quoteIsStale(upgradePreviewAt, Date.now()))) {
      const before = previewNum(upgradePreview?.charged_today)
      const fresh = await refreshUpgradePreview()
      setUpgradeNotice(fresh
        ? (previewNum(fresh.charged_today) !== before
          ? 'The price was updated. Check it, then press Confirm Upgrade again.'
          : 'The price was checked again. Press Confirm Upgrade again to upgrade.')
        : '')
      setUpgrading(false)
      return
    }
    setUpgradeNotice('')

    try {
      const response = await sendOnce(() => fetchWithAuth(`${API_URL}/api/subscriptions/upgrade-plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // quote_ts: charged for the preview's second, so the charge equals
        // the figure shown (backend sixth review 12/16).
        body: JSON.stringify({ target_type: 'premium_state', ...quoteTsField(upgradePreview) })
      }, PAYMENT_TIMEOUT_MS), heldUntilOnline)
      setError('')

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        const changed = readQuoteChanged(response.status, data)
        if (changed) {
          // Nothing was charged: show the fresh figure, confirm again.
          if (changed.fresh) { setUpgradePreview(changed.fresh as any); setUpgradePreviewAt(Date.now()) } else { await refreshUpgradePreview() }
          setUpgradeNotice(changed.detail)
          return
        }
        throw new Error(parseApiError(data, 'Your plan was not upgraded.'))
      }

      const data = await response.json()
      setSuccessMessage(data.message || 'Successfully upgraded to Premium.')
      setShowUpgradeConfirm(false)
      await fetchSubscriptions(token)
      setTimeout(() => setSuccessMessage(''), 5000)
    } catch (err: any) {
      if (isStopped(err)) return
      if (noAnswer(err)) {
        await afterLostAnswer(token, (d) => (d.areas || []).some((a: any) => a.subscription_type === 'premium_state' && (a.status === 'active' || a.status === 'trialing')), () => {
          setSuccessMessage('You are on Premium.')
          setShowUpgradeConfirm(false)
        })
        return
      }
      setError(err.message || 'Your plan was not upgraded.')
    } finally {
      setUpgrading(false)
    }
  }

  const [trialPortal, setTrialPortal] = useState<{ url: string; notice: string } | null>(null)

  const handleManageBilling = async () => {
    const token = safeStorage.get('auth_token')
    if (!token) { router.push('/signin'); return }
    try {
      // Only makes a link to the billing page, so asking again is harmless.
      const response = await keepTrying(async () => askAgainIfGateway(await fetch(`${API_URL}/api/subscriptions/billing-portal`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
      })), { ...heldUntilOnline, maxTries: 5, onWaiting: (_n, offline) => { if (offline) setError(WAITING_FOR_CONNECTION) } })
      setError('')
      if (response.ok) {
        const data = await response.json()
        // Owner 11/29: on a free trial, say what cancelling does BEFORE the
        // Stripe billing page opens (the server's words, 12/27).
        const pageSeesTrial = (subscriptionData?.areas || []).some(
          (sub: any) => sub.status === 'trialing' && sub.payment_platform !== 'apple')
        if (needsTrialWarning(data.on_trial, pageSeesTrial)) {
          setTrialPortal({ url: data.url, notice: data.trial_cancel_notice || trialCancelNotice(null) })
        } else {
          window.location.href = data.url
        }
      } else {
        setError('The billing page did not open. Email info@groundgoat.com and we will help.')
      }
    } catch (err) {
      if (isStopped(err)) return
      setError('The billing page did not open. Email info@groundgoat.com and we will help.')
    }
  }

  // A firm whose plan fully ended renews here (12/21): a new checkout for
  // today's team on the firm's own billing (backend /api/firms/renew-checkout).
  const [renewingFirm, setRenewingFirm] = useState(false)
  const handleFirmRenew = async () => {
    const token = safeStorage.get('auth_token')
    if (!token) { router.push('/signin'); return }
    setRenewingFirm(true)
    setError('')
    try {
      const response = await sendOnce(() => fetchWithAuth(`${API_URL}/api/firms/renew-checkout`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }), heldUntilOnline)
      setError('')
      const data = await response.json()
      if (!response.ok) throw new Error(parseApiError(data, 'Checkout did not open.'))
      // The firm's last bill is still open: paying it brings the plan back
      // (a second plan is never started next to an unpaid one).
      const next = data.checkout_url || data.pay_invoice_url
      if (!next) throw new Error(data.detail || 'Please contact info@groundgoat.com to renew.')
      window.location.href = next
    } catch (err: any) {
      if (isStopped(err)) return
      setError(noAnswer(err) ? NO_ANSWER_ERROR_MESSAGE : err.message || 'Checkout did not open.')
      setRenewingFirm(false)
    }
  }

  const handleReactivate = async () => {
    const token = safeStorage.get('auth_token')
    if (!token) { router.push('/signin'); return }
    setReactivating(true)
    setError('')
    try {
      const response = await sendOnce(() => fetchWithAuth(`${API_URL}/api/subscriptions/reactivate`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
      }), heldUntilOnline)
      setError('')
      const data = await response.json()
      if (!response.ok) {
        throw new Error(parseApiError(data, 'Your subscription was not resumed.'))
      }
      setSuccessMessage(data.message || 'Your subscription has been resumed.')
      // The answer carries the plan as it is now (12/28); an older server: read it.
      if (data.subscription) setSubscriptionData(data.subscription)
      else await fetchSubscriptions(token)
      setTimeout(() => setSuccessMessage(''), 5000)
    } catch (err: any) {
      if (isStopped(err)) return
      if (noAnswer(err)) { await fetchSubscriptions(token); setError(LOST_ANSWER_PLAN); return }
      setError(err.message || 'Your subscription was not resumed.')
    } finally {
      setReactivating(false)
    }
  }

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'active':
        return (
          <span className="inline-flex items-center gap-1 text-xs bg-green-500/20 text-green-400 px-2 py-1 rounded-full">
            <CheckCircle size={12} /> Active
          </span>
        )
      case 'trialing':
        return (
          <span className="inline-flex items-center gap-1 text-xs bg-blue-500/20 text-blue-400 px-2 py-1 rounded-full">
            <CheckCircle size={12} /> 30 Days Free
          </span>
        )
      case 'cancelled':
        return (
          <span className="inline-flex items-center gap-1 text-xs bg-red-500/20 text-red-400 px-2 py-1 rounded-full">
            <AlertTriangle size={12} /> Cancelled
          </span>
        )
      case 'past_due':
        return (
          <span className="inline-flex items-center gap-1 text-xs bg-yellow-500/20 text-yellow-400 px-2 py-1 rounded-full">
            <AlertTriangle size={12} /> Past Due
          </span>
        )
      default:
        return (
          <span className="text-xs bg-gg-gray-700 text-gg-gray-400 px-2 py-1 rounded-full">{status}</span>
        )
    }
  }

  // The site's one date helper (lib/billDate): server date-only values as
  // is, timestamps as the US Central day.
  const formatDate = (dateString: string | null) => billDate(dateString) || 'N/A'

  const getPlanLabel = (type: string) => {
    switch (type) {
      case 'basic_state': return 'Basic'
      case 'premium_state': return 'Premium'
      case 'county': return 'County'
      case 'state': return 'State'
      default: return type
    }
  }

  const getStateName = (abbr: string) => ABBR_TO_STATE[abbr] || abbr

  // What the live rows bill (billed_price when the server sends it, else
  // monthly_price), plus the list total when a coupon makes it differ.
  const liveRowTotals = () => rowsTotals((subscriptionData?.areas || [])
    .filter(sub => sub.status === 'active' || sub.status === 'trialing' || sub.status === 'past_due'))
  const calculateTotalMonthly = (): number => liveRowTotals().pays ?? 0

  // Arriving from the app's "Upgrade to Premium" button
  // (/account/subscription?upgrade=premium): open the confirmation as soon as
  // the subscription has loaded. Must sit above the early returns below so
  // React sees the same hooks on every render.
  useEffect(() => {
    if (loading || typeof window === 'undefined') return
    if (new URLSearchParams(window.location.search).get('upgrade') !== 'premium') return
    const active = subscriptionData?.areas?.filter((sub: any) => sub.status === 'active' || sub.status === 'trialing' || sub.status === 'past_due') || []
    // The server's route decides first (owner 11/30: every Basic user gets
    // a working path): card checkout for granted / Apple-renewal-off /
    // ended plans, the Apple steps for a renewing Apple plan.
    if (upgradeRoute?.path === 'card_checkout' && canManageSubscription()) { setShowPremiumCheckout(true); return }
    if (upgradeRoute?.path === 'apple_device') {
      setTimeout(() => document.getElementById('apple-upgrade')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
      return
    }
    const basic = active[0]?.subscription_type === 'basic_state'
    const apple = active.some((sub: any) => sub.payment_platform === 'apple')
    if (basic && active.length > 0 && !apple && canBuyMore() && upgradeRoute?.path !== 'already_premium') setShowUpgradeConfirm(true)
    // Re-run when the signed-in user arrives too: coming from the app's
    // link, the subscription can load before the user object does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, subscriptionData, user, upgradeRoute])

  // Arriving from the Account page's "Add a State" (?addState=1): open the
  // Add State picker. Apple-billed plans can only change in the app.
  const addStateParamHandled = useRef(false)
  useEffect(() => {
    if (loading || addStateParamHandled.current || typeof window === 'undefined') return
    if (new URLSearchParams(window.location.search).get('addState') !== '1') return
    if (!subscriptionData || !user) return
    addStateParamHandled.current = true
    router.replace('/account/subscription')
    const active = subscriptionData.areas?.filter((sub: any) => sub.status === 'active' || sub.status === 'trialing') || []
    const mode = addStateMode(subscriptionData.areas, subscriptionData.nationwide === true || isNationwidePlan(user))
    if (mode === 'included') {
      // Old links from the app (?addState=1) when the plan has every state.
      setSuccessMessage(NATIONWIDE_INCLUDED_MESSAGE)
    } else if (mode === 'apple_app') {
      setError('You subscribed in the Ground Goat app, so Apple handles your billing. Add states in the app: Profile → Add a State. No iPhone any more? See the steps under Managed through the App Store below.')
    } else if (active.length >= MAX_STATES) {
      setError(`Your plan already covers ${MAX_STATES} states, the most a subscription can include.`)
    } else if (active.length > 0 && canBuyMore()) {
      setShowAddModal(true)
      setError('')
      setAddStateStep('select')
      setSelectedState('')
      fetchAvailableStates()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, subscriptionData, user])

  // Arriving from /upgrade with a state to add (?add=Iowa): open the Add
  // State modal on that state, so it goes through the confirm-and-charge
  // add-state flow rather than a second checkout.
  // Read ONCE: later refetches (after the add itself) must not reopen it.
  const addParamHandled = useRef(false)
  useEffect(() => {
    if (loading || addParamHandled.current || typeof window === 'undefined') return
    const add = new URLSearchParams(window.location.search).get('add')
    if (!add || !subscriptionData || !user) return
    addParamHandled.current = true
    router.replace('/account/subscription')
    const active = subscriptionData.areas?.filter((sub: any) => sub.status === 'active' || sub.status === 'trialing') || []
    const mode = addStateMode(subscriptionData.areas, subscriptionData.nationwide === true || isNationwidePlan(user))
    const apple = mode === 'apple_app'
    const owned = active.some((sub: any) => (STATE_TO_ABBR[add] || add) === sub.state)
    if (mode === 'included') {
      // Old links from the app and /upgrade (?add=Iowa) when the plan has
      // every state: nothing to add, nothing charged.
      setSuccessMessage(NATIONWIDE_INCLUDED_MESSAGE)
    } else if (owned) {
      setSuccessMessage(`${add} is already on your plan.`)
    } else if (apple) {
      setError(`You subscribed in the Ground Goat app, so Apple handles your billing. Add ${add} in the app: Profile → Add a State. No iPhone any more? See the steps under Managed through the App Store below.`)
    } else if (active.length >= MAX_STATES) {
      setError(`Your plan already covers ${MAX_STATES} states, the most a subscription can include.`)
    } else if (active.length > 0 && canBuyMore()) {
      setSelectedState(add)
      setAddStateStep('select')
      setShowAddModal(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, subscriptionData, user])

  if (loading) {
    return (
      <div className="min-h-screen bg-gg-black flex items-center justify-center">
        <Loader2 size={32} className="animate-spin text-gg-pink" />
      </div>
    )
  }

  // Free account (owner 12/17): one plain line, nothing to buy, no price,
  // renewal date or billing control. (A free Basic account may still get
  // Premium: the server's route for it is the plan page.)
  const free = freeTier(subscriptionData, user)
  if (free) {
    const ends = billDate(user?.free_account_expires_at)
    return (
      <div className="min-h-screen bg-gg-black pt-24 pb-12">
        <div className="max-w-3xl mx-auto px-6">
          <div className="flex items-center gap-4 mb-8">
            <Link
              href="/account"
              aria-label="Back to account"
              className="w-10 h-10 bg-gg-gray-800 rounded-lg flex items-center justify-center text-gg-gray-400 hover:text-white hover:bg-gg-gray-700 transition-colors"
            >
              <ArrowLeft size={20} />
            </Link>
            <div>
              <h1 className="font-display text-3xl font-bold text-white">Subscription</h1>
              <p className="text-gg-gray-400">Your plan</p>
            </div>
          </div>
          <div className="card mb-8" data-testid="free-account-plan">
            <h2 className="font-semibold text-white text-lg">{freeAccountLine(free, ends)}</h2>
            <p className="text-gg-gray-400 text-sm mt-2">
              Ground Goat set this up for you. Nothing is billed and there is no card on file.
            </p>
            {free === 'basic_state' && (
              <div className="mt-5">
                <p className="text-gg-gray-400 text-sm mb-3">
                  Want the full map on the website, Land Reports and comparable sales? Premium adds them.
                </p>
                <Link href="/signup?step=2&plan=premium_state" className="btn-primary inline-flex items-center gap-2 text-sm py-2.5 px-4">
                  Get Premium
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>
    )
  }

  // past_due is included here (not just active/trialing) so a failed-payment
  // subscriber still sees their plan, the "Past Due" badge, and a way to fix
  // billing instead of falling into the "No Active Subscription" -> signup
  // path (which would risk a brand-new, double-charging checkout).
  const activeSubscriptions = subscriptionData?.areas?.filter(sub => sub.status === 'active' || sub.status === 'trialing' || sub.status === 'past_due') || []
  const cancelledSubscriptions = subscriptionData?.areas?.filter(sub => sub.status === 'cancelled') || []
  // Apple IAP subscriptions cannot be cancelled, repriced, or have their card
  // updated from the web. When any active sub is Apple-billed we hide the
  // Stripe-only controls (Manage Billing, Add State, Upgrade, Remove) and
  // surface App Store guidance instead.
  const isAppleManaged = activeSubscriptions.some(sub => sub.payment_platform === 'apple')
  const applePastDue = activeSubscriptions.some(sub => sub.payment_platform === 'apple' && sub.status === 'past_due')
  // A Stripe sub that's been cancelled stays "active" (with cancelled_at set)
  // until the paid period ends. Offer a one-click resume to undo the pending
  // cancellation. Apple subs can't be resumed from the web.
  // An end date already past (Stripe's end event is late): nothing left to resume.
  const setToEnd = activeSubscriptions.filter(sub => sub.cancelled_at && !(sub.current_period_end && new Date(sub.current_period_end) <= new Date()))
  const pendingCancellation = !isAppleManaged && setToEnd.length > 0
  const cancellationDate = setToEnd[0]?.current_period_end || null
  // Cancelled during the free trial (owner 12/27): on until the trial ends, never charged.
  const cancelledTrial = setToEnd.find(sub => sub.status === 'trialing' && sub.payment_platform !== 'apple')
  const trialEndDay = cancelledTrial?.trial_end || cancelledTrial?.current_period_end
  const trialRunsUntil = trialEndDay ? formatDate(trialEndDay) : null
  const currentPlanType = activeSubscriptions[0]?.subscription_type || null
  const currentBillingCycle = activeSubscriptions[0]?.billing_cycle || null
  const isBasicPlan = currentPlanType === 'basic_state'
  // Owner 11/30: Apple plan with the renewal already turned off (server route).
  const appleRenewalOff = isAppleManaged && upgradeRoute?.path === 'card_checkout' && !!upgradeRoute?.apple_renewal_off
  const appleAccessUntil = upgradeRoute?.apple_access_until || activeSubscriptions.find(sub => sub.payment_platform === 'apple')?.current_period_end || null
  // Granted (set up by Ground Goat) Basic plans buy Premium by card: there is
  // no Stripe plan to upgrade in place (upgrade-plan would answer "No active
  // subscription found").
  const premiumByCard = upgradeRoute?.path === 'card_checkout' && !upgradeRoute?.apple_billed
  const premiumStates = upgradeRoute?.states || []
  const premiumCycle: BillingCycle = upgradeRoute?.billing_cycle === 'monthly' ? 'monthly' : 'annual'
  // The trialing sub (if any) drives the upgrade modal's "you keep your trial,
  // $0 today" reassurance so an upgrade never reads as an immediate charge.
  const trialingSub = activeSubscriptions.find(sub => sub.status === 'trialing' && sub.trial_end)
  // Owner 2026-11-06: first state + a lower price for each additional state,
  // billed monthly or annually. What one MORE state costs this person:
  //  - a non-primary row already carries it (the additional-state price, or
  //    the flat per-state price on a not-yet-moved older subscription);
  //  - with one state on the current first-state price, it is the plan's
  //    additional-state price; an older flat price is charged as-is.
  const cycle: BillingCycle = currentBillingCycle === 'monthly' ? 'monthly' : 'annual'
  const unit = cycleUnit(cycle)
  const statePlan = currentPlanType === 'premium_state' ? 'premium_state' : 'basic_state'
  const extraRow = activeSubscriptions.find(sub => sub.is_primary === false && sub.monthly_price > 0)
  const firstRowPrice = activeSubscriptions.find(sub => sub.is_primary)?.monthly_price ?? activeSubscriptions[0]?.monthly_price
  const perStatePrice = extraRow
    ? extraRow.monthly_price
    : (firstRowPrice && firstRowPrice > 0 && Math.abs(firstRowPrice - PRICING[statePlan][cycle].first) > 0.005)
      ? firstRowPrice
      : PRICING[statePlan][cycle].additional
  const atStateLimit = activeSubscriptions.length >= MAX_STATES
  // Owner 12/1 (ruling 10): how this account adds a state — lib/addStateMode.
  // forceNewPlan: the server said this account has no card plan to add to.
  // The person's plan covers every U.S. state (server switch ON; legacy
  // county/state plans stay limited, CONTRACT Q8): no states to add or remove.
  const nationwide = subscriptionData?.nationwide === true || isNationwidePlan(user)
  // A new Premium plan bought here covers every state (public switch).
  const sellNationwide = planSwitch.nationwide || nationwide
  const addMode = addStateMode(subscriptionData?.areas, nationwide)
  const addByNewPlan = addMode === 'new_card_plan' || forceNewPlan
  // Manage Billing (Stripe's page) and Remove only for card-billed rows: on a
  // plan Ground Goat set up they were dead ends (sandbox 12/1).
  const manageBillingShown = !isAppleManaged && showsManageBilling(subscriptionData?.areas)
  const grantedOnly = isGrantedOnly(subscriptionData?.areas)
  const newPlanTierKey = newPlanTier(subscriptionData?.areas)
  const newPlanCount = activeSubscriptions.length + 1
  const newPlanTotal = planTotal(newPlanTierKey, cycle, Math.min(newPlanCount, MAX_STATES))
  const newPlanReplacesApple = activeSubscriptions.some(sub => sub.payment_platform === 'apple')
  // Basic -> Premium prices: one plan for every state when nationwide,
  // else one price per state on the plan.
  // What the person pays now = the summed live rows (the same figure as the
  // plan's Total above); what Premium costs = the server's preview, else the
  // same rule the server uses (one unit with the switch ON, else one per
  // live row). So both screens always show identical numbers.
  const previewNum = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const previewStates = previewNum(upgradePreview?.states)
  const upgradeUnits = previewStates ?? (planSwitch.nationwide ? 1 : Math.max(activeSubscriptions.length, 1))
  const basicNowTotal = calculateTotalMonthly()
  const premiumAfterTotal = previewNum(upgradePreview?.renewal_total) ?? previewNum(upgradePreview?.annual_total)
    ?? planTotal('premium_state', cycle, upgradeUnits)
  // The list price beside it, labelled, only when a coupon makes it differ
  // from the price billed (never "(list price $X)" next to the same $X).
  const upgradeListTotal = (() => {
    const l = previewNum(upgradePreview?.list_renewal_total)
    return l != null && Math.abs(l - premiumAfterTotal) > 0.004 ? l : null
  })()
  // The upgrade keeps the plan's own renewal date, so show the SAME day the
  // Plan Overview shows (that row's period end through the one date helper).
  // The preview's "renews_on" text is a UTC day and could read one day later.
  const renewRow = activeSubscriptions[0]
  const renewsOn = billDate(renewRow?.current_period_end) || billDate(upgradePreview?.renews_on_iso) || upgradePreview?.renews_on || null
  const upgradeStatesNote = upgradeUnits > 1 ? ` for all ${upgradeUnits} states` : ''
  const premiumNewTotal = planTotal('premium_state', premiumCycle, sellNationwide ? 1 : Math.max(premiumStates.length, 1))
  // Get Premium box: trial already used -> charged today (or the free days left), said before checkout.
  const premiumTrial = premiumTrialUsed || premiumResume?.how === 'checkout'
    ? trialCopy(false, `$${formatPrice(premiumNewTotal, { cents: true })}/${cycleUnit(premiumCycle)}`, undefined, premiumResume)
    : null
  // The plan row whose status and dates stand for the whole plan.
  const primaryRow = activeSubscriptions.find(sub => sub.is_primary) || activeSubscriptions[0]
  const stateRows = nationwide ? (primaryRow ? [primaryRow] : []) : activeSubscriptions

  return (
    <div className="min-h-screen bg-gg-black pt-24 pb-12">
      <div className="max-w-3xl mx-auto px-6">
        {/* Header */}
        <div className="flex items-center gap-4 mb-8">
          <Link
            href="/account"
            aria-label="Back to account"
            className="w-10 h-10 bg-gg-gray-800 rounded-lg flex items-center justify-center text-gg-gray-400 hover:text-white hover:bg-gg-gray-700 transition-colors"
          >
            <ArrowLeft size={20} />
          </Link>
          <div>
            <h1 className="font-display text-3xl font-bold text-white">Subscription</h1>
            <p className="text-gg-gray-400">{sellNationwide || isFirmMember() || user?.account_type === 'firm_admin' ? 'Manage your plan and billing' : 'Manage your plan, states, and billing'}</p>
          </div>
        </div>

        {/* Success Message */}
        {successMessage && (
          <div className="card bg-green-500/10 border-green-500/30 mb-6">
            <div className="flex items-center gap-2">
              <CheckCircle size={18} className="text-green-400" />
              <p className="text-green-400">{successMessage}</p>
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="card bg-red-500/10 border-red-500/30 mb-6">
            <p className="text-red-400">{error}</p>
          </div>
        )}

        {/* Firm Member Banner */}
        {isFirmMember() && (
          <div className="card bg-gradient-to-r from-blue-500/20 to-indigo-500/20 border-blue-500/30 mb-8">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 bg-blue-500/20 rounded-xl flex items-center justify-center">
                <Building2 className="text-blue-400" size={24} />
              </div>
              <div>
                <h3 className="font-semibold text-white">Firm Member Access</h3>
                <p className="text-gg-gray-400 text-sm">Your access is managed by your firm administrator. Contact them for any subscription changes.</p>
              </div>
            </div>
          </div>
        )}

        {/* App Store managed banner. Owner 11/30: only Apple can change an
            Apple plan, so an Apple-billed person on Android or the website
            gets (1) "upgrade on your iPhone" and (2) for someone with no
            iPhone any more, the steps to turn the renewal off at Apple's own
            page — after which Premium can be bought by card right here. */}
        {isAppleManaged && (
          <div id="apple-upgrade" className="card bg-gradient-to-r from-gg-gray-700/40 to-gg-gray-800/40 border-gg-gray-600 mb-8">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 bg-gg-gray-700 rounded-xl flex items-center justify-center shrink-0">
                <CreditCard className="text-gg-gray-300" size={24} />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-white">Managed through the App Store</h3>
                {appleRenewalOff ? (
                  <>
                    <p className="text-gg-gray-400 text-sm mt-1">
                      Your Apple plan is set to end{appleAccessUntil ? <> on <span className="text-white">{formatDate(appleAccessUntil)}</span></> : null}. Apple will not charge you again.
                    </p>
                    {isBasicPlan && canManageSubscription() && (
                      <>
                        <p className="text-gg-gray-400 text-sm mt-2">
                          Get Premium by card now. Premium starts today and replaces your Apple plan. Apple does not refund the unused part of the Apple plan.
                        </p>
                        <button onClick={() => { setError(''); setShowPremiumCheckout(true) }} className="btn-primary text-sm py-2.5 px-4 mt-3">
                          Get Premium by card
                        </button>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <p className="text-gg-gray-400 text-sm mt-1">
                      You subscribed through the Ground Goat iPhone app, so Apple handles your billing and only Apple can change it.
                    </p>
                    <p className="text-white text-sm font-medium mt-3">Have your iPhone?</p>
                    <p className="text-gg-gray-400 text-sm mt-1">
                      {/* Only Basic can upgrade: a Premium subscriber must never be told to "upgrade to Premium" (owner 12/18). */}
                      {(isBasicPlan || !nationwide) && (
                        <>Open Ground Goat on it and go to <span className="text-white">Profile</span> to {isBasicPlan ? 'upgrade to Premium' : 'add a state'}{isBasicPlan && !nationwide ? ' or add a state' : ''}. </>
                      )}
                      To change your payment method or cancel, open
                      <span className="text-white"> Settings &gt; [your name] &gt; Subscriptions</span>.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowNoIphoneSteps(v => !v)}
                      className="text-gg-pink hover:underline text-sm font-medium mt-3 inline-flex items-center gap-1"
                    >
                      No longer have an iPhone?
                      <ChevronDown size={14} className={showNoIphoneSteps ? 'rotate-180 transition' : 'transition'} />
                    </button>
                    {showNoIphoneSteps && (
                      <ol className="text-gg-gray-400 text-sm mt-2 space-y-1 list-decimal list-inside">
                        <li>Open Apple&apos;s subscriptions page below and sign in with the Apple Account you subscribed with.</li>
                        <li>Choose Ground Goat, then Cancel Subscription. You keep your plan until the end of the time you paid for.</li>
                        {isBasicPlan && <li>Come back to this page. Once Apple tells us the renewal is off, you can get Premium by card right here.</li>}
                      </ol>
                    )}
                  </>
                )}
                {applePastDue && (
                  <p className="text-gg-gray-400 text-sm mt-2">
                    Apple will retry automatically once your payment method is updated.
                  </p>
                )}
                <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3">
                  <a
                    href={upgradeRoute?.apple_cancel_url || APPLE_CANCEL_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-gg-pink hover:underline text-sm"
                  >
                    Open Apple&apos;s subscriptions page
                    <ExternalLink size={14} />
                  </a>
                  <a
                    href={APPLE_CANCEL_HELP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-gg-gray-400 hover:underline text-sm"
                  >
                    Apple&apos;s instructions
                    <ExternalLink size={14} />
                  </a>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Pending cancellation — offer one-click resume */}
        {pendingCancellation && canManageSubscription() && (
          <div className="card bg-yellow-500/10 border-yellow-500/30 mb-8">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 bg-yellow-500/20 rounded-xl flex items-center justify-center shrink-0">
                  <AlertTriangle className="text-yellow-400" size={24} />
                </div>
                <div>
                  <h3 className="font-semibold text-white">Subscription set to cancel</h3>
                  {trialRunsUntil ? (
                    <p className="text-gg-gray-400 text-sm mt-1" data-testid="trial-runs-until">
                      <span className="text-white">{runsUntilText(trialRunsUntil)}</span>{' '}
                      If you resume: {continuesText(trialRunsUntil)}
                    </p>
                  ) : (
                  <p className="text-gg-gray-400 text-sm mt-1">
                    {shownValue(formatDate(cancellationDate))
                      ? `Your subscription will end on ${formatDate(cancellationDate)}. Resume now to keep your access and continue renewing.`
                      : 'Your subscription is scheduled to cancel. Resume now to keep your access and continue renewing.'}
                  </p>
                  )}
                </div>
              </div>
              <button
                onClick={handleReactivate}
                disabled={reactivating}
                className="btn-primary text-sm py-2.5 px-4 flex items-center gap-2 disabled:opacity-50"
              >
                {reactivating && <Loader2 size={16} className="animate-spin" />}
                Resume Subscription
              </button>
            </div>
          </div>
        )}

        {/* Unlimited Access Banner */}
        {subscriptionData?.unlimited && !isFirmMember() && (
          <div className="card bg-gradient-to-r from-gg-pink/20 to-purple-500/20 border-gg-pink/30 mb-8">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-gg-pink/20 rounded-xl flex items-center justify-center shrink-0">
                  <Crown className="text-gg-pink" size={24} />
                </div>
                <div>
                  <h3 className="font-semibold text-white">Management Firm - Unlimited Access</h3>
                  <p className="text-gg-gray-400 text-sm">You have access to all states and counties.</p>
                  {subscriptionData.plan_end_text && (
                    <p className="text-white text-sm mt-1" data-testid="plan-end">Your plan is cancelled. {subscriptionData.plan_end_text}</p>
                  )}
                </div>
              </div>
              {/* Firm admins need a way to update their card / view
                  invoices / cancel even though the "Plan Overview" card
                  is hidden for unlimited accounts. Backend
                  /api/subscriptions/billing-portal already handles
                  firm admins via management_firm_id. Staff (admin/sales)
                  fall into unlimited too but aren't paying customers,
                  so we only surface the button for firm_admin. */}
              {user?.account_type === 'firm_admin' && (
                <button
                  onClick={handleManageBilling}
                  className="bg-gg-pink hover:bg-gg-pink/80 text-gg-black font-semibold py-2.5 px-4 rounded-lg flex items-center gap-2 transition"
                >
                  Manage Billing
                  <ExternalLink size={14} />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Plan Overview Card */}
        {activeSubscriptions.length > 0 && !subscriptionData?.unlimited && canManageSubscription() && (
          <div className="card mb-8">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <h2 className="font-semibold text-white">Plan Overview</h2>
                <span className="text-xs bg-gg-pink/20 text-gg-pink px-2 py-1 rounded-full font-medium">
                  {getPlanLabel(currentPlanType || '')}
                </span>
                {currentBillingCycle && (
                  <span className="text-xs bg-gg-gray-700 text-gg-gray-400 px-2 py-1 rounded-full">
                    {currentBillingCycle === 'annual' ? 'Annual' : 'Monthly'}
                  </span>
                )}
              </div>
              {manageBillingShown && (
                <button
                  onClick={handleManageBilling}
                  className="text-gg-pink hover:underline text-sm flex items-center gap-1"
                >
                  Manage Billing
                  <ExternalLink size={14} />
                </button>
              )}
              {grantedOnly && (
                <span className="text-gg-gray-400 text-sm">Set up by Ground Goat: nothing is billed</span>
              )}
            </div>
            <div className="flex items-end justify-between">
              <div>
                <p className="text-gg-gray-400 text-sm">{currentBillingCycle === 'annual' ? 'Annual Total' : 'Monthly Total'}</p>
                <p className="text-3xl font-bold text-white">${calculateTotalMonthly().toFixed(2)}{/* num-ok: bill amount */}</p>
                {liveRowTotals().list != null && (
                  <p className="text-xs text-gg-gray-500">List price ${(liveRowTotals().list as number).toFixed(2)}{/* num-ok: bill amount */}</p>
                )}
              </div>
              <div className="text-right">
                <p className="text-gg-gray-400 text-sm">
                  {nationwide ? 'Every U.S. state' : `${activeSubscriptions.length} ${activeSubscriptions.length === 1 ? 'state' : 'states'}`}
                </p>
                {nextChargeLine(subscriptionData?.next_payment, billDate) ? (
                  <p className="text-gg-gray-300 text-xs mt-1" data-testid="next-charge-line">
                    {nextChargeLine(subscriptionData?.next_payment, billDate)}
                  </p>
                ) : shownValue(formatDate(activeSubscriptions[0]?.current_period_end ?? null)) && (
                  <p className="text-gg-gray-500 text-xs mt-1">
                    {activeSubscriptions[0]?.cancelled_at ? 'Access until' : 'Renews'} {formatDate(activeSubscriptions[0].current_period_end)}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* No Subscription State */}
        {/* only from our server's own answer (12/23): never when the read failed */}
        {subscriptionData && !subscriptionData.unlimited && activeSubscriptions.length === 0 && (
          <div className="card text-center py-12 mb-8">
            <CreditCard size={48} className="text-gg-gray-600 mx-auto mb-4" />
            <h3 className="font-display text-xl font-semibold text-white mb-2">No Active Subscription</h3>
            {user?.account_type === 'firm_admin' ? (
              <>
                <p className="text-gg-gray-400 mb-6">
                  Your firm&apos;s plan has ended. Renew it to bring your whole team back. Everyone keeps their own sign-in.
                </p>
                <button onClick={handleFirmRenew} disabled={renewingFirm}
                        className="btn-primary inline-flex items-center gap-2 disabled:opacity-50">
                  {renewingFirm ? <Loader2 size={18} className="animate-spin" /> : <Building2 size={18} />}
                  Renew Firm Plan
                </button>
              </>
            ) : premiumByCard && premiumStates.length > 0 && canManageSubscription() ? (
              <>
                {/* Owner 11/30: an ended plan goes straight to Premium for the
                    state(s) it had, not a generic "subscribe" dead end. */}
                <p className="text-gg-gray-400 mb-6">
                  Your plan has ended. Get Premium for {sellNationwide ? 'every U.S. state' : premiumStates.map(getStateName).join(', ')}: the full map on the website, reports, comparable sales and everything in Basic.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button onClick={() => { setError(''); setShowPremiumCheckout(true) }} className="btn-primary inline-flex items-center gap-2">
                    <Crown size={18} />
                    Get Premium
                  </button>
                  <Link href="/signup?step=2" className="text-gg-pink hover:underline text-sm">
                    Choose a different plan
                  </Link>
                </div>
              </>
            ) : (
              <>
                <p className="text-gg-gray-400 mb-6">Subscribe to access auction alerts and sale data.</p>
                <Link href="/signup?step=2" className="btn-primary inline-flex items-center gap-2">
                  <Plus size={18} />
                  Choose a Plan
                </Link>
              </>
            )}
          </div>
        )}

        {/* Your States */}
        {activeSubscriptions.length > 0 && (
          <div className="mb-8">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold text-white">{nationwide ? 'Your Plan' : 'Your States'}</h2>
              {canBuyMore() && (addMode === 'add_to_card_plan' || addByNewPlan) && !atStateLimit && (
                <button
                  onClick={() => {
                    setShowAddModal(true)
                    setError('')
                    setAddStateStep('select')
                    setSelectedState('')
                    setPromoCode('')
                    setPromoValidation(null)
                    fetchAvailableStates()
                  }}
                  className="text-gg-pink hover:underline text-sm flex items-center gap-1"
                >
                  <Plus size={14} />
                  Add State
                </button>
              )}
            </div>
            <div className="space-y-3">
              {/* Nationwide: one card for the whole plan (every state), with
                  the plan's total; the only action is cancelling a plan
                  that is down to its one row (CONTRACT §2.6). */}
              {stateRows.map((sub) => (
                <div key={sub.id} className="card">
                  {/* flex-wrap + ml-auto (owner 12/26): on a 320-375 px screen the
                      confirm pair drops under the text, right-aligned, instead of
                      squeezing; on desktop it stays on the row, Keep at the right
                      edge where "Cancel" was. */}
                  <div className="flex flex-wrap items-center justify-between gap-y-3">
                    <div className="flex items-center gap-4 min-w-0">
                      <div className="w-10 h-10 bg-gg-pink/10 rounded-lg flex items-center justify-center">
                        <MapPin className="text-gg-pink" size={20} />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <h3 className="font-medium text-white">
                            {nationwide ? 'Every U.S. state' : sub.county ? `${sub.county}, ${getStateName(sub.state)}` : getStateName(sub.state)}
                          </h3>
                          {getStatusBadge(sub.status)}
                        </div>
                        <p className="text-sm text-gg-gray-500">
                          {(() => {
                            const p = nationwide ? liveRowTotals() : rowPrice(sub)
                            const unit = sub.billing_cycle === 'annual' ? 'yr' : 'mo'
                            return (
                              <>
                                {/* num-ok: bill amount */}${(p.pays ?? 0).toFixed(2)}/{unit}
                                {p.list != null && <span className="text-gg-gray-600"> · list price ${p.list.toFixed(2)}/{unit}</span>}{/* num-ok: bill amount */}
                              </>
                            )
                          })()}
                        </p>
                      </div>
                    </div>
                    <div className="ml-auto">
                      {canManageSubscription() && !sub.cancelled_at && !isAppleManaged && isCardBilled(sub)
                        && (!nationwide || activeSubscriptions.length === 1) && (
                        showRemoveConfirm === sub.id ? (
                          <div className="flex items-center gap-2 shrink-0">
                            {/* Red first, Keep last: Keep sits at the right
                                edge where "Cancel" / "Remove" was clicked. */}
                            <button
                              onClick={() => {
                                if (!confirmArmed(removeOpenedAt, Date.now())) return
                                handleRemoveState(sub.id)
                              }}
                              disabled={removingId === sub.id || !removeArmed}
                              className="text-sm font-semibold py-1.5 px-3 rounded-lg bg-red-600 hover:bg-red-500 text-white flex items-center gap-1 disabled:opacity-50"
                            >
                              {removingId === sub.id ? (
                                <Loader2 size={14} className="animate-spin" />
                              ) : null}
                              {activeSubscriptions.length === 1 ? 'Cancel Subscription' : 'Remove'}
                            </button>
                            <button
                              onClick={() => setShowRemoveConfirm(null)}
                              className="text-sm font-semibold py-1.5 px-3 rounded-lg btn-fill-gray min-w-[6.5rem] flex items-center justify-center"
                            >
                              Keep
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => { setRemoveOpenedAt(Date.now()); setShowRemoveConfirm(sub.id) }}
                            className="text-sm font-semibold py-1.5 px-3 rounded-lg flex items-center gap-1 btn-fill-gray"
                          >
                            <Minus size={14} />
                            {nationwide ? 'Cancel' : 'Remove'}
                          </button>
                        )
                      )}
                    </div>
                  </div>
                  {showRemoveConfirm === sub.id && activeSubscriptions.length === 1 && (
                    <div className="mt-3 pt-3 border-t border-gg-gray-700">
                      <p className="text-yellow-400 text-sm flex items-start gap-2">
                        <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                        <span>{cancelWarning(sub.status, sub.current_period_end ? formatDate(sub.current_period_end) : null)}</span>
                      </p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Upgrade Plan Card */}
        {isBasicPlan && activeSubscriptions.length > 0 && !isAppleManaged
          && (premiumByCard ? canManageSubscription() : canBuyMore()) && upgradeRoute?.path !== 'already_premium' && (
          <div className="card mb-8 bg-gradient-to-r from-purple-500/10 to-gg-pink/10 border-purple-500/20">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 bg-purple-500/20 rounded-lg flex items-center justify-center">
                  <ArrowUpCircle className="text-purple-400" size={20} />
                </div>
                <div>
                  <h3 className="font-medium text-white">Upgrade to Premium</h3>
                  <p className="text-sm text-gg-gray-400">
                    {premiumByCard
                      ? <>Get premium features for ${formatPrice(premiumNewTotal, { cents: true })}/{cycleUnit(premiumCycle)}{sellNationwide ? ' for every U.S. state' : ''}</>
                      : <>Get premium features for ${formatPrice(premiumAfterTotal, { cents: true })}/{unit}{upgradeStatesNote} (you pay ${formatPrice(basicNowTotal, { cents: true })}/{unit} now)</>}
                  </p>
                </div>
              </div>
              <button
                onClick={() => { setError(''); premiumByCard ? setShowPremiumCheckout(true) : setShowUpgradeConfirm(true) }}
                className="btn-primary text-sm py-2 px-4"
              >
                Upgrade
              </button>
            </div>
          </div>
        )}

        {/* Cancelled Subscriptions */}
        {cancelledSubscriptions.length > 0 && (
          <div className="mb-8">
            <h2 className="font-semibold text-white mb-4">Cancelled</h2>
            <div className="space-y-3">
              {cancelledSubscriptions.map((sub) => (
                <div key={sub.id} className="card opacity-60">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 bg-gg-gray-700 rounded-lg flex items-center justify-center">
                      <MapPin className="text-gg-gray-500" size={20} />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <h3 className="font-medium text-white">
                          {isNationwideRow(sub, sellNationwide) ? 'Every U.S. state' : sub.county ? `${sub.county}, ${getStateName(sub.state)}` : getStateName(sub.state)}
                        </h3>
                        {getStatusBadge(sub.status)}
                      </div>
                      {shownValue(formatDate(sub.current_period_end ?? null)) && (
                        <p className="text-sm text-gg-gray-500">
                          Access until {formatDate(sub.current_period_end)}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Help Section */}
        <div className="card mt-8 bg-gg-gray-800/50">
          <h3 className="font-semibold text-white mb-2">Need Help?</h3>
          <p className="text-gg-gray-400 text-sm mb-4">
            Have questions about your subscription or billing? We're here to help.
          </p>
          <Link href="/contact" className="text-gg-pink hover:underline text-sm">
            Contact Support →
          </Link>
        </div>

        {/* Add State Modal */}
        {showAddModal && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-6">
            <div role="dialog" aria-modal="true" className="bg-gg-gray-900 border border-gg-gray-700 rounded-2xl w-full max-w-md p-6">
              <DialogKeys onClose={() => setShowAddModal(false)} />
              <div className="flex items-center justify-between mb-6">
                <h2 className="font-display text-xl font-semibold text-white">
                  {addStateStep === 'confirm' ? 'Confirm & Add State' : 'Add a State'}
                </h2>
              </div>

              {addStateStep === 'select' && (
                <>
                  {/* State Dropdown */}
                  <div className="mb-4">
                    <label id="subscription-state-label" className="block text-sm font-medium text-gg-gray-300 mb-2">State</label>
                    <div className="relative">
                      <button
                        id="subscription-state-button"
                        aria-labelledby="subscription-state-label subscription-state-button"
                        aria-expanded={showStateDropdown}
                        onClick={() => setShowStateDropdown(!showStateDropdown)}
                        className="w-full bg-white border border-gray-300 rounded-lg px-4 py-3 text-left text-[#1a1a1a] flex items-center justify-between focus:border-gg-pink focus:outline-none"
                      >
                        <span className={selectedState ? 'text-[#1a1a1a]' : 'text-gray-400'}>
                          {selectedState || 'Select a state...'}
                        </span>
                        <ChevronDown size={20} className="text-gray-400" />
                      </button>
                      {showStateDropdown && (
                        <div className="absolute z-10 w-full mt-1 bg-white border border-gray-300 rounded-lg shadow-xl max-h-60 overflow-y-auto">
                          {loadingStates ? (
                            <div className="px-4 py-3 text-gray-500 flex items-center gap-2">
                              <Loader2 size={16} className="animate-spin" /> Loading...
                            </div>
                          ) : availableStates.map(state => {
                            const isSubscribed = activeSubscriptions.some(
                              sub => getStateName(sub.state) === state || sub.state === STATE_TO_ABBR[state]
                            )
                            return (
                              <button
                                key={state}
                                onClick={() => {
                                  if (!isSubscribed) {
                                    setSelectedState(state)
                                    setShowStateDropdown(false)
                                  }
                                }}
                                disabled={isSubscribed}
                                className={`w-full px-4 py-3 text-left ${isSubscribed ? 'text-gray-400 cursor-not-allowed' : 'text-[#1a1a1a] hover:bg-gray-100'}`}
                              >
                                {state} {isSubscribed ? '(subscribed)' : ''}
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Selected State Preview */}
                  {selectedState && (
                    <div className="mb-4 bg-gg-gray-800 rounded-lg p-4 border border-gg-gray-700">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-white font-medium">{selectedState}</p>
                          <p className="text-gg-gray-400 text-sm">Full state coverage</p>
                        </div>
                        <p className="text-white font-semibold">
                          {/* num-ok: bill amount */}{addByNewPlan ? `$${formatPrice(newPlanTotal, { cents: true })}/${unit} for ${newPlanCount} states` : `$${perStatePrice.toFixed(2)}/${unit}`}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Promo Code (a new card plan takes codes on Stripe's checkout page) */}
                  <div className={addByNewPlan ? 'hidden' : 'mb-6'}>
                    <label htmlFor="subscription-promo-code-optional" className="block text-sm font-medium text-gg-gray-300 mb-2">
                      <Tag size={14} className="inline mr-1" />
                      Promo Code (optional)
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="subscription-promo-code-optional"
                        type="text"
                        value={promoCode}
                        onChange={(e) => { setPromoCode(e.target.value); setPromoValidation(null) }}
                        placeholder="Enter code"
                        className="flex-1 bg-gg-gray-800 border border-gg-gray-700 rounded-lg px-4 py-2.5 text-white placeholder-gg-gray-500 focus:border-gg-pink focus:outline-none"
                      />
                      <button
                        onClick={validatePromoCode}
                        disabled={!promoCode.trim() || validatingPromo}
                        className="btn-secondary text-sm px-4 disabled:opacity-50"
                      >
                        {validatingPromo ? <Loader2 size={16} className="animate-spin" /> : 'Apply'}
                      </button>
                    </div>
                    {promoValidation && !promoValidation.valid && (
                      <p className="text-sm mt-2 text-red-400">
                        {promoValidation.error || 'Invalid promo code'}
                      </p>
                    )}
                    {promoValidation && promoValidation.valid && (() => {
                      const { discountAmount, newPrice } = computeDiscountedPrice(perStatePrice)
                      const label = promoValidation.discount_type === 'percentage'
                        ? `${promoValidation.discount_value}% off`
                        : `$${(promoValidation.discount_value || 0).toFixed(2)} off` // num-ok: bill amount
                      return (
                        <div className="mt-2 bg-green-500/10 border border-green-500/30 rounded-lg p-3 text-sm">
                          <p className="text-green-400 font-medium flex items-center gap-1">
                            <CheckCircle size={14} /> Promo applied: {label}
                          </p>
                          <div className="mt-2 space-y-1 text-xs">
                            <div className="flex justify-between text-gg-gray-400">
                              <span>Base price</span>
                              <span>${perStatePrice.toFixed(2)}/{unit}{/* num-ok: bill amount */}</span>
                            </div>
                            <div className="flex justify-between text-green-400">
                              <span>Discount</span>
                              <span>−${discountAmount.toFixed(2)}{/* num-ok: bill amount */}</span>
                            </div>
                            <div className="flex justify-between text-white font-semibold pt-1 border-t border-gg-gray-700">
                              <span>New price</span>
                              <span>${newPrice.toFixed(2)}/{unit}{/* num-ok: bill amount */}</span>
                            </div>
                          </div>
                        </div>
                      )
                    })()}
                  </div>

                  {error && (
                    <p className="text-red-400 text-sm mb-4">{error}</p>
                  )}

                  <div className="flex gap-3">
                    <button
                      onClick={proceedToConfirm}
                      disabled={!selectedState}
                      className="btn-primary flex-1 flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      Continue
                    </button>
                  </div>
                </>
              )}

              {addStateStep === 'confirm' && addByNewPlan && (
                <>
                  <p className="text-gg-gray-300 text-sm mb-4">
                    Add <span className="text-white font-medium">{selectedState}</span> with one {newPlanTierKey === 'premium_state' ? 'Premium' : 'Basic'} plan for all {newPlanCount} of your states, paid by card.
                  </p>
                  <div className="bg-gg-gray-800 border border-gg-gray-700 rounded-lg p-4 mb-4 space-y-2">
                    <div className="flex justify-between text-sm gap-4">
                      <span className="text-gg-gray-400">States</span>
                      <span className="text-white font-medium text-right">
                        {newPlanStates(subscriptionData?.areas, STATE_TO_ABBR[selectedState] || selectedState).map((st) => getStateName(st)).join(', ')}
                      </span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-gg-gray-700">
                      <span className="text-white font-semibold">New plan</span>
                      <span className="text-white font-semibold">${formatPrice(newPlanTotal, { cents: true })}/{unit}</span>
                    </div>
                  </div>
                  <p className="text-gg-gray-500 text-xs mb-4">
                    {newPlanReplacesApple
                      ? 'It replaces your Apple plan, which is set to end. Apple does not refund the unused part of the Apple plan.'
                      : 'It replaces the access Ground Goat set up for you.'}
                    {' '}You finish on Stripe&apos;s secure checkout page.
                  </p>
                  {error && (
                    <p className="text-red-400 text-sm mb-4">{error}</p>
                  )}
                  <div className="flex gap-3">
                    <button
                      onClick={() => { setAddStateStep('select'); setError('') }}
                      disabled={addingState}
                      className="btn-secondary flex-1 disabled:opacity-50"
                    >
                      Back
                    </button>
                    <button
                      onClick={handleNewPlanCheckout}
                      disabled={addingState}
                      className="btn-primary flex-1 flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {addingState ? (<><Loader2 size={18} className="animate-spin" /> Opening...</>) : 'Continue to checkout'}
                    </button>
                  </div>
                </>
              )}

              {addStateStep === 'confirm' && !addByNewPlan && (() => {
                const { discountAmount, newPrice } = computeDiscountedPrice(perStatePrice)
                const hasPromo = promoValidation?.valid
                return (
                  <>
                    <p className="text-gg-gray-300 text-sm mb-4">
                      Please confirm to add <span className="text-white font-medium">{selectedState}</span> to your subscription.
                    </p>

                    <div className="bg-gg-gray-800 border border-gg-gray-700 rounded-lg p-4 mb-4 space-y-2">
                      <div className="flex justify-between text-sm">
                        <span className="text-gg-gray-400">State</span>
                        <span className="text-white font-medium">{selectedState}</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-gg-gray-400">Base price</span>
                        <span className="text-white">${perStatePrice.toFixed(2)}/{unit}{/* num-ok: bill amount */}</span>
                      </div>
                      {hasPromo && (
                        <>
                          <div className="flex justify-between text-sm">
                            <span className="text-gg-gray-400">
                              Promo <span className="text-gg-pink">({promoCode.toUpperCase()})</span>
                            </span>
                            <span className="text-green-400">−${discountAmount.toFixed(2)}{/* num-ok: bill amount */}</span>
                          </div>
                        </>
                      )}
                      <div className="flex justify-between pt-2 border-t border-gg-gray-700">
                        <span className="text-white font-semibold">New charge</span>
                        <span className="text-white font-semibold">${newPrice.toFixed(2)}/{unit}{/* num-ok: bill amount */}</span>
                      </div>
                    </div>

                    <p className="text-gg-gray-500 text-xs mb-4">
                      {trialingSub
                        ? <>Nothing is charged today — this state is added to your 30 days free. When your free days end, it is billed at ${newPrice.toFixed(2)}/{unit}.{/* num-ok: bill amount */}</>
                        : <>Your card on file will be charged a prorated amount today based on the days remaining in your current billing cycle. Future invoices will include this state at ${newPrice.toFixed(2)}/{unit}.{/* num-ok: bill amount */}</>}
                    </p>

                    {error && (
                      <p className="text-red-400 text-sm mb-4">{error}</p>
                    )}

                    <div className="flex gap-3">
                      <button
                        onClick={() => { setAddStateStep('select'); setError('') }}
                        disabled={addingState}
                        className="btn-secondary flex-1 disabled:opacity-50"
                      >
                        Back
                      </button>
                      <button
                        onClick={handleAddState}
                        disabled={addingState}
                        className="btn-primary flex-1 flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        {addingState ? (
                          <><Loader2 size={18} className="animate-spin" /> Charging...</>
                        ) : (
                          <><CheckCircle size={18} /> Confirm & Charge</>
                        )}
                      </button>
                    </div>
                  </>
                )
              })()}
              {/* Owner 12/1: no × on a popup — text-only Cancel at the very bottom. */}
              <PopupCancel tone="dark" onClick={() => {
                setShowAddModal(false)
                setSelectedState('')
                setPromoCode('')
                setPromoValidation(null)
                setError('')
                setAddStateStep('select')
              }} />
            </div>
          </div>
        )}

        {/* Upgrade Confirmation Modal */}
        {trialPortal && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-6">
            <div role="dialog" aria-modal="true" className="bg-gg-gray-900 border border-gg-gray-700 rounded-2xl w-full max-w-md p-6">
              <DialogKeys onClose={() => setTrialPortal(null)} />
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 bg-yellow-500/20 rounded-full flex items-center justify-center">
                  <AlertTriangle className="text-yellow-400" size={20} />
                </div>
                <h3 className="text-xl font-semibold text-white">Before you go to billing</h3>
              </div>
              <p className="text-white mb-6">{trialPortal.notice}</p>
              <div className="flex gap-3">
                <button
                  onClick={() => setTrialPortal(null)}
                  className="flex-1 bg-gg-pink hover:bg-gg-pink/80 text-gg-black font-semibold py-2.5 px-4 rounded-lg transition"
                >
                  Keep My Free Trial
                </button>
                <button
                  onClick={() => { window.location.href = trialPortal.url }}
                  className="flex-1 bg-[#E4E4E7] hover:bg-white text-black font-semibold py-2.5 px-4 rounded-lg transition"
                >
                  Continue to Billing
                </button>
              </div>
            </div>
          </div>
        )}

        {showUpgradeConfirm && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-6">
            <div role="dialog" aria-modal="true" className="bg-gg-gray-900 border border-gg-gray-700 rounded-2xl w-full max-w-md p-6">
              <DialogKeys onClose={() => setShowUpgradeConfirm(false)} />
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 bg-purple-500/20 rounded-full flex items-center justify-center">
                  <ArrowUpCircle className="text-purple-400" size={20} />
                </div>
                <h3 className="text-xl font-semibold text-white">Upgrade to Premium</h3>
              </div>
              <p className="text-gg-gray-400 mb-4">
                Your plan will switch from Basic (${formatPrice(basicNowTotal, { cents: true })}/{unit}) to Premium (${formatPrice(premiumAfterTotal, { cents: true })}/{unit}){upgradeStatesNote}.
              </p>
              {trialingSub ? (
                <div className="mb-6 rounded-lg border-2 border-gg-pink/50 bg-gg-pink/10 p-3">
                  <p className="text-white font-semibold text-sm">You&apos;re in your 30 days free — upgrading keeps them.</p>
                  <p className="text-gg-gray-300 text-sm mt-1">
                    <span className="text-white font-medium">$0.00 charged today.</span> Your free days continue until{' '}
                    <span className="text-white font-medium">{formatDate(trialingSub.trial_end)}</span>. Only then will you be billed for
                    Premium — <span className="text-white font-medium">${formatPrice(premiumAfterTotal, { cents: true })}/{unit}</span>
                    {upgradeUnits > 1 ? ` (${upgradeUnits} states)` : ''}.
                  </p>
                  {cancelledTrial && <p className="text-white font-semibold text-sm mt-1">Upgrading turns your plan back on.</p>}
                </div>
              ) : (
                <p className="text-gg-gray-500 text-sm mb-6">
                  {upgradePreview && previewNum(upgradePreview.charged_today) != null ? (
                    <>
                      <span className="text-white font-medium">${formatPrice(upgradePreview.charged_today, { cents: true })} charged today</span>
                      {previewNum(upgradePreview.premium_until_renewal) != null && previewNum(upgradePreview.credit_for_unused) != null && (
                        <>{' '}(Premium through {renewsOn}: ${formatPrice(upgradePreview.premium_until_renewal, { cents: true })}, less ${formatPrice(upgradePreview.credit_for_unused, { cents: true })} credit for the unused part of your current plan).</>
                      )}
                      {' '}Your plan keeps its original date{renewsOn ? <> and renews on <span className="text-white font-medium">{renewsOn}</span></> : null} at ${formatPrice(premiumAfterTotal, { cents: true })}/{unit}
                      {upgradeListTotal != null && <> (list price ${formatPrice(upgradeListTotal, { cents: true })}/{unit})</>}.
                    </>
                  ) : (
                    <>Your card is charged today for Premium up to your plan&apos;s next renewal date, less a credit for the unused part of your current plan. Your plan keeps its original renewal date.</>
                  )}
                </p>
              )}
              {/* A failed upgrade (e.g. card declined) must show HERE — the
                  page-level error sits behind this modal's overlay. */}
              {error && (
                <p className="text-red-400 text-sm mb-4">{error}</p>
              )}
              {upgradeNotice && (
                <p className="text-gg-pink text-sm mb-4" data-testid="upgrade-quote-notice">{upgradeNotice}</p>
              )}
              <div className="flex gap-3">
                <button onClick={() => { setShowUpgradeConfirm(false); setError(''); setUpgradeNotice('') }} className="btn-solid-secondary flex-1" disabled={upgrading}>
                  Cancel
                </button>
                <button
                  onClick={handleUpgradePlan}
                  disabled={upgrading}
                  className="btn-primary flex-1 flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {upgrading ? (
                    <><Loader2 size={16} className="animate-spin" /> Upgrading...</>
                  ) : (
                    'Confirm Upgrade'
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Premium by card (owner 11/30): granted Basic, Apple Basic
            with renewal off, or an ended plan. */}
        {showPremiumCheckout && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-6">
            <div role="dialog" aria-modal="true" className="bg-gg-gray-900 border border-gg-gray-700 rounded-2xl w-full max-w-md p-6">
              <DialogKeys onClose={() => setShowPremiumCheckout(false)} />
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 bg-gg-pink/20 rounded-full flex items-center justify-center">
                  <Crown className="text-gg-pink" size={20} />
                </div>
                <h3 className="text-xl font-semibold text-white">Get Premium</h3>
              </div>
              {sellNationwide ? (
                <p className="text-gg-gray-400 mb-3">
                  Premium for every U.S. state:{' '}
                  <span className="text-white font-medium">${formatPrice(premiumNewTotal, { cents: true })}/{cycleUnit(premiumCycle)}</span>, paid by card.
                </p>
              ) : premiumStates.length > 0 ? (
                <p className="text-gg-gray-400 mb-3">
                  Premium for {premiumStates.map(getStateName).join(', ')}:{' '}
                  <span className="text-white font-medium">${formatPrice(premiumNewTotal, { cents: true })}/{cycleUnit(premiumCycle)}</span>, paid by card.
                </p>
              ) : (
                <p className="text-gg-gray-400 mb-3">Choose the states for your Premium plan.</p>
              )}
              <p className="text-gg-gray-500 text-sm mb-6">
                {upgradeRoute?.apple_renewal_off
                  ? `Premium starts as soon as you pay and replaces your Apple plan${appleAccessUntil ? ` (set to end ${formatDate(appleAccessUntil)})` : ''}. Apple does not refund the unused Apple time, and Apple will not charge you again.`
                  : upgradeRoute?.reason === 'granted'
                    ? 'Premium starts as soon as you pay and replaces the Basic access Ground Goat set up for you.'
                    : 'You enter your card on the next, secure page. You can cancel anytime.'}
              </p>
              {premiumTrial && (
                <p className="text-white text-sm font-medium mb-4" data-testid="trial-continues">{premiumTrial.chargeNotice || premiumTrial.assurance}</p>
              )}
              {error && <p className="text-red-400 text-sm mb-4">{error}</p>}
              <div className="flex gap-3">
                <button onClick={() => { setShowPremiumCheckout(false); setError('') }} className="btn-secondary flex-1" disabled={startingCheckout}>
                  Cancel
                </button>
                <button
                  onClick={handlePremiumCheckout}
                  // Wait until the server's switch is read, so the price
                  // above is the one checkout bills.
                  disabled={startingCheckout || !planSwitch.ready}
                  className="btn-primary flex-1 flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {startingCheckout ? (<><Loader2 size={16} className="animate-spin" /> Opening...</>) : 'Continue to checkout'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
