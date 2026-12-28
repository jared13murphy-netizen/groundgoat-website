'use client'

import { useState, useEffect, useMemo, useRef, Suspense } from 'react'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { User, CreditCard, LogOut, MapPin, ChevronRight, CheckCircle, AlertCircle, Loader2, Users, Mail, Trash2, Bell, Gift, Tags, Building2 } from 'lucide-react'

import { isRestrictedIndividual, isNationwidePlan, getAllowedStates, formatStateList } from '@/lib/stateAccess'
import { trackCheckoutResult } from '@/lib/googleTags'
import { addStateMode } from '@/lib/addStateMode'
import { usePlanSwitch } from '@/hooks/usePlanSwitch'
import { profileBadge } from '@/lib/profileBadge'
import { freeTier, freeAccountLine, hasAnyPlan } from '@/lib/freeAccount'
import { billDate } from '@/lib/billDate'
import { firmPaymentProblemFromMe } from '@/lib/firmPayment'
import FirmPaymentBanner from '@/components/FirmPaymentBanner'
import { appPlatform, appReturnUrl } from '@/lib/appOrigin'
import { planPolls, confirmPlan, appReturnView, checkoutFinished, type CheckoutFacts } from '@/lib/checkoutReturn'
import DialogKeys from '@/components/DialogKeys'
import { mayLeavePage, SIGNED_OUT } from '@/lib/signedOut'
import { createPageReporter, whoReason } from '@/lib/pageOutcome'
import { safeStorage } from '@/lib/safeStorage'
import { clearResume, REFERRAL_KEY } from '@/lib/signupResume'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

function AccountContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const subscriptionSuccess = searchParams.get('subscription') === 'success'
  // Stripe fills {CHECKOUT_SESSION_ID} into the success URL (backend 11/20).
  const checkoutSessionId = subscriptionSuccess ? searchParams.get('session_id') : null
  // A checkout started in a tab the Android/iPhone app opened (backend adds
  // &app= to Stripe's return address, 12/20): the app promised "You'll come
  // right back here", so this page says so and opens the app.
  const appReturn = subscriptionSuccess ? appPlatform(searchParams.get('app')) : null
  const [user, setUser] = useState<any>(null)
  // Owner 12/13: firm website + phone are required; firms from before that
  // keep full access but are asked for what is missing (list from the server).
  const [firmMissing, setFirmMissing] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [hasSubscription, setHasSubscription] = useState<boolean | null>(null)
  // What Stripe says about the checkout in ?session_id= (null = none / unknown).
  const [checkoutFacts, setCheckoutFacts] = useState<CheckoutFacts>(null)
  const [subscriptionData, setSubscriptionData] = useState<any>(null)
  // True for Basic / Premium subscribers — the plans whose day-to-day
  // use happens in the mobile app rather than on the website.
  const isStatePlan = Boolean(
    subscriptionData?.areas?.some(
      (a: any) => (a.subscription_type === 'basic_state' || a.subscription_type === 'premium_state')
        && (a.status === 'active' || a.status === 'trialing'),
    ),
  )
  // Premium subscribers also get the website map for their state(s)
  // (owner 2026-09-15, item 18). The app CTA below must not tell them their
  // plan lives only in the app.
  // Plan actions right on the Account page (owner 11/11): Add a State and, for
  // Basic, Upgrade to Premium. Apple-billed plans change in the app.
  const activeStateAreas = (subscriptionData?.areas || []).filter(
    (a: any) => ['basic_state', 'premium_state'].includes(a.subscription_type) && ['active', 'trialing'].includes(a.status),
  )
  // Owner 12/1 (ruling 10): only an Apple plan that still RENEWS has to change
  // through Apple; one whose renewal is off adds a state by card like a plan
  // Ground Goat set up (lib/addStateMode).
  const appleBilled = addStateMode(subscriptionData?.areas) === 'apple_app'
  const onBasic = activeStateAreas.length > 0 && activeStateAreas.every((a: any) => a.subscription_type === 'basic_state')
  // Nationwide plans (server switch ON, CONTRACT §2.2/§2.4): the plan already
  // covers every state, so there is no state to add anywhere.
  const nationwide = isNationwidePlan(user) || subscriptionData?.nationwide === true
  // A plan bought just now with the server's switch ON covers every state,
  // even before /me catches up (success banner only).
  const planSwitch = usePlanSwitch()
  const newPlanNationwide = nationwide || (planSwitch.ready && planSwitch.nationwide)
  const canAddState = !nationwide && activeStateAreas.length > 0 && activeStateAreas.length < 5
  const hasWebMap = isRestrictedIndividual(user)
  // Free account (owner 12/17): never billed, every state, no plan offers.
  const free = freeTier(user, subscriptionData)
  const freeEnds = billDate(user?.free_account_expires_at)
  const webMapStates = !hasWebMap ? '' : nationwide ? 'every U.S. state' : formatStateList(getAllowedStates(user) || [])
  const [sendingVerification, setSendingVerification] = useState(false)
  const [verificationSent, setVerificationSent] = useState(false)
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  // What this page ended up showing, told to our server (lib/pageOutcome,
  // 12/23). Observation only: it decides nothing on this page.
  const pageReport = useMemo(() => createPageReporter('account', API_URL), [])
  const meStatusRef = useRef<number | null>(null)
  useEffect(() => () => pageReport.stop(), [pageReport])
  useEffect(() => {
    if (loading) return
    const why = `${whoReason(meStatusRef.current, user, { map: hasWebMap })}, plan: ${
      hasSubscription === null ? 'not read' : hasSubscription ? 'yes' : 'none'}`
    const pastDue = !subscriptionData?.unlimited && subscriptionData?.areas?.some((a: any) => a.status === 'past_due')
    if (appReturn) pageReport.report('app_return', why)
    else if (hasSubscription === false) pageReport.report(pastDue ? 'payment_due_card' : 'no_plan_card', why)
    else if (hasWebMap) pageReport.report('map_button', why)
    else pageReport.report(hasSubscription === null ? 'plan_unknown' : 'no_map_button', why)
  }, [loading, hasSubscription, hasWebMap, appReturn, user, subscriptionData, pageReport])

  useEffect(() => {
    // Back from a firm's payment: that sign-up is finished (as in magic-link).
    if (searchParams.get('firm') === 'true') safeStorage.remove(REFERRAL_KEY)
    const token = safeStorage.get('auth_token')
    pageReport.begin()
    if (!token) {
      pageReport.report('to_signin', 'no sign-in on this browser', { left: true })
      router.push('/signin')
      return
    }

    // Try to get cached user first
    const cachedUser = safeStorage.get('user')
    if (cachedUser) {
      setUser(JSON.parse(cachedUser))
    }

    // Fetch fresh user data and subscription status
    fetchUserAndSubscription(token)
  }, [router])

  const fetchUserAndSubscription = async (token: string) => {
    try {
      // Fetch user data
      const userResponse = await fetchWithAuth(`${API_URL}/api/auth/me`)
      meStatusRef.current = userResponse.status

      if (!userResponse.ok) {
        throw new Error(SIGNED_OUT) // only our server's own 401/403 gets here (lib/apiRoute)
      }

      const userData = await userResponse.json()
      setUser(userData)
      if (userData.account_type === 'firm_admin' || userData.account_type === 'firm_user') {
        fetchWithAuth(`${API_URL}/api/firm/profile`)
          .then(r => (r.ok ? r.json() : null))
          .then(p => setFirmMissing(Array.isArray(p?.missing_required) ? p.missing_required : []))
          .catch(() => {})
      }
      safeStorage.set('user', JSON.stringify(userData))

      // Skip subscription check for admins and firm users (firm users inherit firm access)
      if (userData.account_type === 'groundgoat_admin' ||
          userData.account_type === 'groundgoat_sales' ||
          userData.account_type === 'firm_admin' ||
          userData.account_type === 'firm_user') {
        setHasSubscription(true)
        setLoading(false)
        return
      }

      // Ask Stripe (through our backend) what this Checkout really did, FIRST
      // (12/20): only a finished checkout is worth waiting for. The page used
      // to poll 5 times 2 s apart on ?subscription=success alone, so opening
      // it without paying sat on "Loading..." ~9 s, then said "Your payment
      // went through". Also feeds the Google Ads purchase conversion
      // (TEDDYco 11/19): `purchase` only when money was collected now, a $0
      // free trial pushes `start_trial`, a plain visit pushes nothing.
      let facts: CheckoutFacts = null
      if (subscriptionSuccess && checkoutSessionId && checkoutSessionId.startsWith('cs_')) {
        try {
          const r = await fetchWithAuth(`${API_URL}/api/subscriptions/checkout-result?session_id=${encodeURIComponent(checkoutSessionId)}`)
          facts = r.ok ? await r.json() : null
        } catch { facts = null }
        if (facts) trackCheckoutResult(facts as any)
        setCheckoutFacts(facts)
      }

      // The plan itself, from the account. A finished checkout waits a few
      // seconds for Stripe's webhook; anything else is read once.
      const { areas, hasPlan } = await confirmPlan(planPolls(subscriptionSuccess, facts), {
        readAreas: async () => {
          const subsResponse = await fetchWithAuth(`${API_URL}/api/subscriptions/areas`)
          // "No plan" may only come from our server's own 200 answer (12/23):
          // anything else leaves the page as it is, never the "choose a plan" card.
          if (!subsResponse.ok) throw new Error('plan not known')
          return await subsResponse.json()
        },
        // A free account (owner 12/17) has a plan even with no rows.
        hasPlan: (a) => hasAnyPlan(a),
        wait: (ms) => new Promise(resolve => setTimeout(resolve, ms)),
      })
      if (areas !== null) setSubscriptionData(areas)
      setHasSubscription(hasPlan)
    } catch (err) {
      if (mayLeavePage(err)) {
        pageReport.report('to_signin', `${whoReason(meStatusRef.current)}, our server said not signed in`, { left: true })
        safeStorage.remove('auth_token')
        safeStorage.remove('user')
        router.push('/signin')
      }
    } finally {
      setLoading(false)
    }
  }

const handleResendVerification = async () => {
    const token = safeStorage.get('auth_token')
    if (!token) return

    setSendingVerification(true)
    try {
      const response = await fetch(`${API_URL}/api/auth/send-verification`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      })

      if (response.ok) {
        setVerificationSent(true)
      }
    } catch (err) {
      console.error('Failed to send verification email:', err)
    } finally {
      setSendingVerification(false)
    }
}
  
  const handleLogout = () => {
    clearResume()
    safeStorage.remove('auth_token')
    safeStorage.remove('user')
    router.push('/')
  }

  const handleDeleteAccount = async () => {
    setDeleting(true)
    setDeleteError(null)

    try {
      const response = await fetchWithAuth(`${API_URL}/api/auth/me`, {
        method: 'DELETE',
      })

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.detail || 'Failed to delete account')
      }

      // Clear local storage and redirect to home
      safeStorage.remove('auth_token')
      safeStorage.remove('user')
      router.push('/')
    } catch (err: any) {
      setDeleteError(err.message)
    } finally {
      setDeleting(false)
    }
  }

  if (loading && appReturn) {
    return (
      <div className="min-h-screen bg-gg-black flex items-center justify-center px-6 pt-24 pb-12">
        <div className="card max-w-md w-full text-center" data-testid="app-return-confirming">
          <Loader2 className="text-gg-gray-300 mx-auto mb-4 animate-spin" size={40} />
          <h1 className="font-display text-xl font-bold text-white">Confirming your plan…</h1>
        </div>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gg-black flex items-center justify-center">
        <div className="text-white">Loading...</div>
      </div>
    )
  }

  if (appReturn) {
    // "You're all set" only when the account really has a live plan (12/20).
    const view = appReturnView(false, hasSubscription, checkoutFacts)
    if (view === 'not_completed') {
      return (
        <div className="min-h-screen bg-gg-black flex items-center justify-center px-6 pt-24 pb-12">
          <div className="card max-w-md w-full text-center" data-testid="app-return-not-completed">
            <AlertCircle className="text-yellow-500 mx-auto mb-4" size={48} />
            <h1 className="font-display text-2xl font-bold text-white mb-2">Your payment was not completed</h1>
            <p className="text-gg-gray-300 mb-6">No plan was added and you were not charged.</p>
            <Link href="/signup?step=2" className="btn-primary w-full inline-flex items-center justify-center gap-2">
              Back to choosing a plan
            </Link>
            <a href={appReturnUrl(appReturn)} className="block mt-4 text-sm text-gg-gray-400 hover:text-white">
              Return to the Ground Goat app
            </a>
          </div>
        </div>
      )
    }
    if (view === 'setting_up') {
      return (
        <div className="min-h-screen bg-gg-black flex items-center justify-center px-6 pt-24 pb-12">
          <div className="card max-w-md w-full text-center" data-testid="app-return-setting-up">
            <Loader2 className="text-blue-400 mx-auto mb-4 animate-spin" size={40} />
            <h1 className="font-display text-2xl font-bold text-white mb-2">Your payment went through</h1>
            <p className="text-gg-gray-300 mb-6">Your plan is still being set up. This usually takes under a minute.</p>
            <button type="button" onClick={() => window.location.reload()}
              className="btn-primary w-full inline-flex items-center justify-center gap-2">
              Check again
            </button>
            <a href={appReturnUrl(appReturn)} className="block mt-4 text-sm text-gg-gray-400 hover:text-white">
              Return to the Ground Goat app
            </a>
          </div>
        </div>
      )
    }
    return (
      <div className="min-h-screen bg-gg-black flex items-center justify-center px-6 pt-24 pb-12">
        <div className="card max-w-md w-full text-center" data-testid="app-return">
          <CheckCircle className="text-green-500 mx-auto mb-4" size={48} />
          <h1 className="font-display text-2xl font-bold text-white mb-2">You&apos;re all set</h1>
          <p className="text-gg-gray-300 mb-6">
            Your plan is ready. Return to the Ground Goat app to start using it.
          </p>
          <a href={appReturnUrl(appReturn)} className="btn-primary w-full inline-flex items-center justify-center gap-2">
            Return to the Ground Goat app
          </a>
          <Link href="/account" className="block mt-4 text-sm text-gg-gray-400 hover:text-white">
            Stay on the website
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gg-black pt-24 pb-12">
      <div className="max-w-4xl mx-auto px-6">
        {/* Subscription success / still-finalising.

            OWNER BUG (2026-07-31): this banner used to render on
            `subscriptionSuccess` alone — i.e. purely because the URL said
            ?subscription=success — so it appeared ABOVE the "No active
            subscription / Choose a Plan" card whenever provisioning hadn't
            landed yet. The customer was told both that they were activated
            and that they had no subscription. Stripe redirects the buyer
            back the instant they pay and the webhook arrives a moment
            later, so this was reachable in production, not just locally.

            Now it reflects the check above: confirmed -> success; Stripe says
            the checkout finished but no plan yet -> an honest "we're
            finalising it"; no finished checkout (page opened directly,
            12/20) -> nothing, and the "choose a plan" card shows. */}
        {subscriptionSuccess && hasSubscription === true && (
          <div className="mb-6 bg-green-500/10 border border-green-500/30 rounded-lg p-4 flex items-center gap-3">
            <CheckCircle className="text-green-500 flex-shrink-0" size={24} />
            <div>
              <p className="text-green-400 font-medium">Subscription activated!</p>
              <p className="text-green-400/70 text-sm">
                {!newPlanNationwide
                  ? 'You now have access to your selected areas.'
                  : onBasic
                    ? 'Your Basic plan covers every U.S. state in the Ground Goat app.'
                    : user?.account_type === 'individual'
                      ? 'Your Premium plan covers every U.S. state.'
                      : 'Your plan covers every U.S. state.'}
              </p>
            </div>
          </div>
        )}
        {subscriptionSuccess && hasSubscription === false && checkoutFinished(checkoutFacts) && (
          <div className="mb-6 bg-blue-500/10 border border-blue-500/30 rounded-lg p-4 flex items-center gap-3">
            <Loader2 className="text-blue-400 flex-shrink-0 animate-spin" size={24} />
            <div>
              <p className="text-blue-400 font-medium">Finalising your subscription…</p>
              <p className="text-blue-400/70 text-sm">
                Your payment went through. Access usually appears within a minute —
                refresh this page shortly. If it doesn&apos;t, contact us and we&apos;ll sort it out.
              </p>
            </div>
          </div>
        )}

{/* Email Verification Banner */}
        {user && !user.is_verified && (
          <div className="mb-6 bg-blue-500/10 border border-blue-500/30 rounded-lg p-4">
            <div className="flex items-start gap-3">
              <Mail className="text-blue-400 flex-shrink-0 mt-0.5" size={24} />
              <div className="flex-1">
                <p className="text-blue-400 font-medium">Verify your email address</p>
                <p className="text-blue-400/70 text-sm mb-3">
                  Please check your inbox and click the verification link to complete your account setup.
                </p>
                {verificationSent ? (
                  <p className="text-green-400 text-sm flex items-center gap-2">
                    <CheckCircle size={16} />
                    Verification email sent! Check your inbox.
                  </p>
                ) : (
                  <button
                    onClick={handleResendVerification}
                    disabled={sendingVerification}
                    className="text-blue-400 hover:text-blue-300 text-sm font-medium flex items-center gap-2"
                  >
                    {sendingVerification ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        Sending...
                      </>
                    ) : (
                      'Resend verification email'
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
        
        {/* No Subscription / Past Due Warning */}
        {hasSubscription === false && (() => {
          const pastDueArea = !subscriptionData?.unlimited &&
            subscriptionData?.areas?.find((a: any) => a.status === 'past_due')

          if (pastDueArea) {
            return (
              <div className="mb-6 bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-4">
                <div className="flex items-start gap-3">
                  <AlertCircle className="text-yellow-500 flex-shrink-0 mt-0.5" size={24} />
                  <div className="flex-1">
                    <p className="text-yellow-400 font-medium">Your subscription needs renewing</p>
                    <p className="text-yellow-400/70 text-sm mb-3">Your last payment didn&apos;t go through, so your account is paused. Update your payment method to pick up right where you left off.</p>
                    <Link href="/account/subscription" className="btn-primary inline-flex items-center gap-2 text-sm py-2">
                      Update payment
                      <ChevronRight size={16} />
                    </Link>
                  </div>
                </div>
              </div>
            )
          }

          return (
            <div className="mb-6 bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="text-yellow-500 flex-shrink-0 mt-0.5" size={24} />
                <div className="flex-1">
                  <p className="text-yellow-400 font-medium">No active subscription</p>
                  <p className="text-yellow-400/70 text-sm mb-3">Subscribe to access auction alerts, sale results, and more.</p>
                  <Link href="/signup?step=2" className="btn-primary inline-flex items-center gap-2 text-sm py-2">
                    Choose a Plan
                    <ChevronRight size={16} />
                  </Link>
                </div>
              </div>
            </div>
          )
        })()}

        {/* Plan actions: Add a State / Upgrade to Premium */}
        {/* Owner 11/12: accounts upgraded by hand (manual_access) are treated
            like staff and get no plan offers. */}
        {activeStateAreas.length > 0 && (canAddState || onBasic) && !subscriptionData?.manual_access && (
          <div className="mb-6 card">
            <h3 className="font-semibold text-white mb-1">Grow your plan</h3>
            {appleBilled ? (
              <p className="text-gg-gray-400 text-sm">
                You subscribed in the Ground Goat app, so Apple handles your billing. To {nationwide ? 'upgrade to Premium' : <>add a state{onBasic ? ' or upgrade to Premium' : ''}</>}, open the app and go to <span className="text-white">Profile</span>.
                {' '}No iPhone any more?{' '}
                <Link href="/account/subscription#apple-upgrade" className="text-gg-pink hover:underline">See your options</Link>.
              </p>
            ) : (
              <>
                <p className="text-gg-gray-400 text-sm mb-4">
                  {nationwide
                    ? 'Your plan covers every U.S. state. Upgrade to Premium for the full map on the website, comparable sales and Land Reports.'
                    : <>Add another state for every county in it{onBasic ? ', or upgrade to Premium for the full map on the website, comparable sales and Land Reports' : ''}.</>}
                </p>
                <div className="flex flex-col sm:flex-row gap-3">
                  {canAddState && (
                    <Link href="/account/subscription?addState=1" className="btn-secondary inline-flex items-center justify-center gap-2 text-sm py-2.5">
                      <MapPin size={16} />
                      Add a State
                    </Link>
                  )}
                  {onBasic && (
                    <Link href="/account/subscription?upgrade=premium" className="btn-primary inline-flex items-center justify-center gap-2 text-sm py-2.5">
                      Upgrade to Premium
                      <ChevronRight size={16} />
                    </Link>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* Download App CTA */}
        <div className="mb-6 bg-gradient-to-r from-gg-pink/10 to-gg-pink-dark/10 border-2 border-gg-pink/40 rounded-xl p-6">
          <div className="flex flex-col sm:flex-row items-center gap-5">
            <div className="w-16 h-16 rounded-2xl flex-shrink-0 overflow-hidden">
              <Image
                src="/app-icon.png"
                alt="Ground Goat App"
                width={64}
                height={64}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="flex-1 text-center sm:text-left">
              {/* State subscribers use their plan in the APP — the website is
                  for account and billing (owner, 2026-07-31). Say so plainly
                  and keep the download one tap away, without making it read
                  like the website is broken. */}
              <h3 className="font-display text-xl font-bold text-white mb-1">
                {hasWebMap
                  ? `Your plan covers ${webMapStates} — here and in the app`
                  : isStatePlan || free ? 'Your plan lives in the app' : 'Download the Ground Goat App'}
              </h3>
              <p className="text-gg-gray-300 text-sm">
                {hasWebMap
                  ? `Open the map to see every auction, sale result and parcel in ${webMapStates}. The Ground Goat app adds real-time auction alerts on your phone.`
                  : free
                  ? 'Your free account is built for the Ground Goat app — that\u2019s where you\u2019ll find the interactive map, real-time auction alerts and sale results.'
                  : isStatePlan
                  ? 'Your plan is built for the Ground Goat app — that\u2019s where you\u2019ll find the interactive map, real-time auction alerts and sale results. Manage your plan and billing here on the website any time.'
                  : 'Get real-time auction alerts, browse listings, and never miss a sale. The full Ground Goat experience, right in your pocket.'}
              </p>
            </div>
            <div className="flex flex-col gap-2 w-full sm:w-auto">
              {hasWebMap && (
                <Link
                  href="/access"
                  className="btn-primary text-sm py-3 px-6 whitespace-nowrap font-semibold text-center inline-flex items-center justify-center gap-2"
                >
                  <MapPin size={16} />
                  Open the Map
                </Link>
              )}
              <a
                href="https://apps.apple.com/us/app/ground-goat/id6753321116"
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary text-sm py-3 px-6 whitespace-nowrap font-semibold text-center"
              >
                Download on the App Store
              </a>
              <a
                href="https://play.google.com/store/apps/details?id=com.groundgoat.app"
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary text-sm py-3 px-6 whitespace-nowrap font-semibold text-center"
              >
                Get it on Google Play
              </a>
            </div>
          </div>
        </div>

        {/* Header */}
        <div className="mb-8">
          <h1 className="font-display text-4xl font-bold text-white mb-2">Account</h1>
          <p className="text-gg-gray-400">Manage your Ground Goat subscription and settings</p>
        </div>

        {firmPaymentProblemFromMe(user) && <FirmPaymentBanner isAdmin={user?.account_type === 'firm_admin'} />}

        {/* Profile Card */}
        <div className="card mb-8">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 bg-gradient-to-br from-gg-pink to-gg-pink-dark rounded-full flex items-center justify-center">
              <span className="text-2xl font-bold text-black">
                {user?.first_name?.[0]}{user?.last_name?.[0]}
              </span>
            </div>
            <div>
              <h2 className="text-xl font-semibold text-white">
                {user?.first_name} {user?.last_name}
              </h2>
              <p className="text-gg-gray-400">{user?.email}</p>
              <span className="inline-block mt-1 bg-gg-pink/20 text-gg-pink text-xs font-medium px-2 py-1 rounded-full">
                {profileBadge(user, subscriptionData ? (subscriptionData.areas || []) : null, planSwitch.planLabels)}
              </span>
              {free && (
                <p className="text-sm text-white mt-2" data-testid="account-free-line">{freeAccountLine(free, freeEnds)}</p>
              )}
            </div>
          </div>
        </div>

        {firmMissing.length > 0 && (
          <div className="mb-6 rounded-xl border border-amber-500 bg-amber-500/10 p-4 flex items-start gap-3" data-testid="account-firm-missing-prompt">
            <AlertCircle className="text-amber-400 flex-shrink-0 mt-0.5" size={20} />
            <div className="flex-1">
              <p className="text-white font-medium">
                Your firm&apos;s {firmMissing.map(m => (m === 'website' ? 'website' : 'phone number')).join(' and ')} {firmMissing.length > 1 ? 'are' : 'is'} required.
              </p>
              {user?.account_type === 'firm_admin' ? (
                <Link href="/account/firm-logo" className="inline-flex items-center gap-2 text-sm font-semibold px-4 py-2 mt-3 rounded-lg bg-gg-pink text-gg-black hover:bg-gg-pink/90 transition-colors">Add it now</Link>
              ) : (
                <p className="text-sm text-gg-gray-300 mt-1">Please ask your firm admin to add {firmMissing.length > 1 ? 'them' : 'it'}.</p>
              )}
            </div>
          </div>
        )}

        {/* Menu Items */}
        <div className="space-y-4">
          <MenuItem
            icon={<User size={20} />}
            label="Edit Profile"
            description="Update your name and contact info"
            href="/account/profile"
          />
          
          {/* Subscription & Areas — for individuals AND firm admins.
              Both account types need access to the Stripe billing
              portal (update card / view invoices / cancel) and to see
              what plan they're on. Firm admins were previously missing
              from this gate, which left them no way to update their
              card from the website — they could only navigate to
              Team Management. */}
          {(user?.account_type === 'individual' || user?.account_type === 'firm_admin') && (
            <MenuItem
              icon={<CreditCard size={20} />}
              label="Subscription"
              description={
                user?.account_type === 'firm_admin'
                  ? 'Manage your firm plan, billing, and payment method'
                  : free ? 'Your free account'
                  : newPlanNationwide ? 'Manage your plan and billing' : 'Manage your plan, states, and billing'
              }
              href="/account/subscription"
            />
          )}

          {/* Firm details (logo, website, phone) - owner 12/13 */}
          {user?.account_type === 'firm_admin' && (
            <MenuItem
              icon={<Building2 size={20} />}
              label="Firm Details"
              description="Your firm's logo, website, and phone"
              href="/account/firm-logo"
            />
          )}

          {/* Team Management - Only for Firm Admins */}
          {user?.account_type === 'firm_admin' && (
            <MenuItem
              icon={<Users size={20} />}
              label="Team Management"
              description="Add and manage your firm's team members"
              href="/account/team"
            />
          )}

          {/* Note Categories (owner 11/11) - Only for Firm Admins: rename or
              delete the firm's own categories in the notes dropdown. */}
          {user?.account_type === 'firm_admin' && (
            <MenuItem
              icon={<Tags size={20} />}
              label="Note Categories"
              description="Edit or delete your firm's note categories"
              href="/account/note-categories"
            />
          )}

          <MenuItem
            icon={<Bell size={20} />}
            label="Notifications"
            description="Choose what you hear about and how"
            href="/account/notifications"
          />
          {/* Owner 10/1: the Share Ground Goat card shows only for people it
              has been turned on for (admin Referrals screen); Tracy for now. */}
          {user?.referral_sharing_enabled && (
            <MenuItem
              icon={<Gift size={20} />}
              label="Share Ground Goat"
              description="Your QR code and link, and what you've earned from referrals"
              href="/account/referrals"
            />
          )}
        </div>

        {/* App Settings Note */}
        <div className="mt-6 p-4 bg-gg-gray-800/50 rounded-lg">
          <p className="text-gg-gray-400 text-sm">
            Additional settings can be managed in the Ground Goat mobile app.
          </p>
        </div>

        {/* Admin Link */}
        {(user?.account_type === 'groundgoat_admin' || user?.account_type === 'groundgoat_sales') && (
          <div className="mt-8 pt-8 border-t border-gg-gray-800">
            <Link
              href="/admin/dashboard"
              className="card flex items-center justify-between hover:border-gg-pink"
            >
              <div>
                <h3 className="font-semibold text-white">Admin Dashboard</h3>
                <p className="text-sm text-gg-gray-400">Access admin tools and analytics</p>
              </div>
              <ChevronRight className="text-gg-gray-500" />
            </Link>
          </div>
        )}

        {/* Logout */}
        <div className="mt-8">
          <button
            onClick={handleLogout}
            className="flex items-center gap-2 text-red-400 hover:text-red-300 transition-colors"
          >
            <LogOut size={20} />
            Sign Out
          </button>
        </div>

        {/* Delete Account */}
        <div className="mt-8 pt-8 border-t border-gg-gray-800">
          <button
            onClick={() => setShowDeleteModal(true)}
            className="flex items-center gap-2 text-gg-gray-500 hover:text-red-400 transition-colors text-sm"
          >
            <Trash2 size={16} />
            Delete Account
          </button>
        </div>

        {/* Delete Account Modal */}
        {showDeleteModal && (
          <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
            <div role="dialog" aria-modal="true" className="bg-gg-gray-900 rounded-xl p-6 max-w-md w-full border border-gg-gray-700">
              <DialogKeys onClose={() => setShowDeleteModal(false)} />
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 bg-red-500/20 rounded-full flex items-center justify-center">
                  <Trash2 className="text-red-500" size={20} />
                </div>
                <h3 className="text-xl font-semibold text-white">Delete Account</h3>
              </div>

              <p className="text-gg-gray-400 mb-4">
                Are you sure you want to delete your account? This action cannot be undone. Your Goat Search questions are kept unless you email info@groundgoat.com and ask us to delete them.
              </p>

              {deleteError && (
                <div className="mb-4 bg-red-500/10 border border-red-500/30 rounded-lg p-3 flex items-start gap-2">
                  <AlertCircle className="text-red-500 flex-shrink-0 mt-0.5" size={18} />
                  <p className="text-red-400 text-sm">{deleteError}</p>
                </div>
              )}

              <div className="flex gap-3">
                <button
                  onClick={() => {
                    setShowDeleteModal(false)
                    setDeleteError(null)
                  }}
                  className="flex-1 btn-secondary"
                  disabled={deleting}
                >
                  Cancel
                </button>
                <button
                  onClick={handleDeleteAccount}
                  disabled={deleting}
                  className="flex-1 bg-red-600 hover:bg-red-700 text-white font-medium py-2 px-4 rounded-lg transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {deleting ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      Deleting...
                    </>
                  ) : (
                    'Delete Account'
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  )
}

function MenuItem({ icon, label, description, href }: { icon: React.ReactNode, label: string, description: string, href: string }) {
  return (
    <Link href={href} className="card flex items-center justify-between hover:border-gg-gray-600">
      <div className="flex items-center gap-4">
        <div className="w-10 h-10 bg-gg-gray-700 rounded-lg flex items-center justify-center text-gg-gray-300">
          {icon}
        </div>
        <div>
          <h3 className="font-medium text-white">{label}</h3>
          <p className="text-sm text-gg-gray-400">{description}</p>
        </div>
      </div>
      <ChevronRight className="text-gg-gray-500" />
    </Link>
  )
}

export default function AccountPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-gg-black flex items-center justify-center">
        <Loader2 className="animate-spin text-gg-pink" size={32} />
      </div>
    }>
      <AccountContent />
    </Suspense>
  )
}
