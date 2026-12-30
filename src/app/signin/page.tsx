'use client'

import { useState, useEffect, useMemo, useRef, Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { Eye, EyeOff, ArrowRight, CheckCircle } from 'lucide-react'
import { parseApiError } from '@/lib/parseApiError'
import { isAllowedForExplore, tutorialsRedirect } from '@/lib/stateAccess'
import { safeRedirect } from '@/lib/safeRedirect'
import { hasAnyPlan } from '@/lib/freeAccount'
import { hasNoPlan } from '@/lib/upgradeLanding'
import { signinErrorText, forgotPasswordErrorText, signinLanding, SIGNIN_STILL_LOADING, SIGNIN_NOT_KEPT } from '@/lib/signinRoute'
import { AskAgain, isStopped, keepTrying, WAITING_FOR_CONNECTION } from '@/lib/keepTrying'
import { funnelEvent } from '@/lib/funnelEvent'
import { rememberAppOrigin } from '@/lib/appOrigin'
import { reach, flushPending } from '@/lib/apiReach'
import { useKeepReaching } from '@/lib/useKeepReaching'
import { createPageReporter, whoReason, signinOutcome } from '@/lib/pageOutcome'
import { safeStorage } from '@/lib/safeStorage'
import { clearResume } from '@/lib/signupResume'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

function SignInContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const justRegistered = searchParams.get('registered') === 'true'
  // ?redirect= is honored for every same-site path (lib/safeRedirect; never
  // another site), 12/20 — lib/signinRoute decides: a person with no plan
  // still reaches the plan step, and /access only for people with the
  // website map. /tutorials (the 48-hour email, CONTRACT §8) for everyone.
  const redirectParam = safeRedirect(searchParams.get('redirect'), '')
  // Opened by the app (?app=android|ios): remembered for this tab (lib/appOrigin).
  const appParam = searchParams.get('app')
  useEffect(() => { rememberAppOrigin(appParam) }, [appParam])
  // Log rows a visit could not send (nothing answered) go now.
  useEffect(() => { void flushPending(API_URL, 'site') }, [])
  const tutorialsDest = tutorialsRedirect(redirectParam)
  
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [showForgotPassword, setShowForgotPassword] = useState(false)
  const [resetEmailSent, setResetEmailSent] = useState(false)
  
  const [formData, setFormData] = useState({
    email: '',
    password: '',
  })

  // Signed in, but the profile / plan check has not answered: the page asks
  // again by itself until it does. A newer sign-in, typing in the form or
  // leaving the page ends the older one.
  const signinNo = useRef(0)
  const [note, setNote] = useState('')
  // The sign-in and reset requests themselves: they wait and finish on their own.
  const { send, stop, note: sendNote } = useKeepReaching(API_URL)
  const stopWaiting = () => { if (stop()) setLoading(false) }
  useEffect(() => () => { signinNo.current += 1 }, [])

  // What this page ended up showing, told to our server (lib/pageOutcome,
  // 12/23). Observation only: it decides nothing below.
  const pageReport = useMemo(() => createPageReporter('signin', API_URL), [])
  useEffect(() => () => pageReport.stop(), [pageReport])

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value })
    setError('')
    stopWaiting()
    if (note) { signinNo.current += 1; setNote(''); setLoading(false) }
  }

  /** After a good password: read the profile and plans, then go on. */
  const routeAfterSignIn = async (accessToken: string) => {
    const no = ++signinNo.current
    try {
      await keepTrying(() => openAccount(accessToken), {
        alive: () => signinNo.current === no,
        onWaiting: (_tries, offline) => setNote(offline ? WAITING_FOR_CONNECTION : SIGNIN_STILL_LOADING),
      })
    } catch (e) {
      if (!isStopped(e)) throw e
    }
  }

  const openAccount = async (accessToken: string) => {
    let userData: any
    try {
      const userResponse = await reach(API_URL, '/api/auth/me', {
        headers: { 'Authorization': `Bearer ${accessToken}` },
      }, { action: 'signin_profile', email: formData.email })
      if (userResponse.status === 401 || userResponse.status === 403) {
        setNote('')
        setError(signinErrorText(userResponse.status === 403 ? 403 : 500))
        pageReport.report('account_not_loaded', `who am I: ${userResponse.status}`)
        return
      }
      if (!userResponse.ok) throw new Error(`me HTTP ${userResponse.status}`)
      userData = await userResponse.json()
    } catch {
      // Not reported: the page reporter's own "still_waiting" says so.
      throw new AskAgain('account not read')
    }
    safeStorage.set('user', JSON.stringify(userData))

    const isIndividual = !['groundgoat_admin', 'groundgoat_sales', 'firm_admin', 'firm_user'].includes(userData.account_type)
      && !isAllowedForExplore(userData)
    let plansKnown = true
    let noPlan = false
    let hadPlan = false
    if (isIndividual && !tutorialsDest) {
      try {
        const subsResponse = await reach(API_URL, '/api/subscriptions/areas', {
          headers: { 'Authorization': `Bearer ${accessToken}` },
        }, { action: 'signin_plans', email: formData.email })
        if (!subsResponse.ok) throw new Error(`areas HTTP ${subsResponse.status}`)
        const subsData = await subsResponse.json()
        // Live plan = active / trialing / past_due (lib/upgradeLanding); a
        // cancelled or expired plan is no plan. Firm/staff unlimited and a
        // free account (owner 12/17) always have one.
        noPlan = hasNoPlan(subsData) && !hasAnyPlan(subsData, userData)
      } catch {
        plansKnown = false
      }
    }
    if (noPlan && plansKnown) {
      // A plan that ended (owner 12/27): GET /api/subscriptions lists every
      // row, ended ones too. Not read = the plan step, as before.
      try {
        const pastResponse = await reach(API_URL, '/api/subscriptions', {
          headers: { 'Authorization': `Bearer ${accessToken}` },
        }, { action: 'signin_past_plans', email: formData.email })
        if (pastResponse.ok) {
          const past = await pastResponse.json()
          hadPlan = Array.isArray(past) && past.length > 0
        }
      } catch { /* the plan step, as before */ }
    }
    const landing = signinLanding({
      accountType: userData.account_type,
      allowedForExplore: isAllowedForExplore(userData),
      redirect: redirectParam,
      tutorialsDest,
      plansKnown,
      noPlan,
      hadPlan,
    })
    const why = `${whoReason(200, userData, { map: isAllowedForExplore(userData) })}, plan: ${
      !isIndividual || tutorialsDest ? 'not asked' : !plansKnown ? 'not read' : noPlan ? 'none' : 'yes'}`
    if ('retry' in landing) {
      throw new AskAgain('plans not read')
    }
    setNote('')
    if (landing.toPlanStep) funnelEvent(API_URL, 'signin_sent_to_plan_step', { token: accessToken })
    pageReport.report(signinOutcome(landing.go, landing.toPlanStep), `${why}, go ${landing.go}`, { left: true })
    router.push(landing.go)
  }

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    setNote('')
    pageReport.begin()

    let response: Response
    try {
      // Sent again by itself, by the second route too, until our server
      // answers (lib/keepReaching).
      response = await send('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // The server matches any capitals; spaces trimmed here too.
          email: formData.email.trim(),
          password: formData.password,
        }),
      }, { action: 'login', email: formData.email })
    } catch (e) {
      if (isStopped(e)) return // changed or left while waiting
      setError(signinErrorText(500))
      pageReport.report('signin_failed', `sign-in: page error, shown: ${signinErrorText(500)}`)
      setLoading(false)
      return
    }

    try {
      if (!response.ok) {
        setError(signinErrorText(response.status))
        pageReport.report('signin_failed', `sign-in: ${response.status}, shown: ${signinErrorText(response.status)}`)
        return
      }
      const data = await response.json()
      clearResume() // a sign-up left half done in this browser (12/28)
      if (!safeStorage.set('auth_token', data.access_token)) {
        setError(SIGNIN_NOT_KEPT)
        pageReport.report('signin_failed', `sign-in: ${response.status}, the browser refuses storage, shown: ${SIGNIN_NOT_KEPT}`)
        return
      }
      if (data.refresh_token) {
        safeStorage.set('refresh_token', data.refresh_token)
      }
      await routeAfterSignIn(data.access_token)
    } catch {
      setError(signinErrorText(500))
      pageReport.report('signin_failed', `sign-in: ${response.status}, page error, shown: ${signinErrorText(500)}`)
    } finally {
      setLoading(false)
    }
  }

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formData.email) {
      setError('Please enter your email address')
      return
    }

    setLoading(true)
    setError('')

    // "Check your email" only when our server said so (12/23: a bank's work
    // network never let five requests through and the page said "sent" five
    // times). The server's answer is the same whether or not an account
    // exists, so this still says nothing about the address.
    try {
      const response = await send('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: formData.email.trim() }),
      }, { action: 'forgot_password', email: formData.email })
      if (response.ok) {
        setError('')
        setResetEmailSent(true)
      } else {
        setError(forgotPasswordErrorText(response.status))
      }
      setLoading(false)
    } catch (e) {
      if (isStopped(e)) return // changed or left while waiting
      setError(forgotPasswordErrorText(500))
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-gg-black flex items-center justify-center pt-24 pb-12">
      <div className="max-w-md w-full mx-auto px-6">
        {/* Logo */}
        <div className="text-center mb-8">
          <Link href="/" className="inline-block mb-8">
            <Image src="/logo.png" alt="Ground Goat" width={150} height={50} className="h-12 w-auto" />
          </Link>
          <h1 className="font-display text-3xl font-bold text-white mb-2">
            {showForgotPassword ? 'Reset Password' : 'Welcome Back'}
          </h1>
          <p className="text-gg-gray-400">
            {showForgotPassword 
              ? 'Enter your email to receive a reset link' 
              : 'Sign in to your Ground Goat account'
            }
          </p>
        </div>

        {/* Success message for new registration */}
        {justRegistered && !showForgotPassword && (
          <div className="mb-6 bg-green-500/10 border border-green-500/30 rounded-lg p-4 flex items-center gap-3">
            <CheckCircle className="text-green-500" size={20} />
            <p className="text-green-400 text-sm">Account created! Please sign in.</p>
          </div>
        )}

        {/* Password Reset Success */}
        {resetEmailSent && (
          <div className="card text-center">
            <CheckCircle className="text-gg-pink mx-auto mb-4" size={48} />
            <h2 className="font-display text-xl font-semibold text-white mb-2">Check Your Email</h2>
            <p className="text-gg-gray-400 mb-6">
              If an account exists with that email, we've sent a password reset link.
            </p>
            <button
              onClick={() => {
                setShowForgotPassword(false)
                setResetEmailSent(false)
              }}
              className="btn-secondary"
            >
              Back to Sign In
            </button>
          </div>
        )}

        {/* Sign In Form */}
        {!resetEmailSent && !showForgotPassword && (
          <form onSubmit={handleSignIn} className="card">
            <div className="space-y-6">
              <div>
                <label htmlFor="signin-email" className="block text-sm font-medium text-gg-gray-300 mb-2">Email</label>
                <input
                  id="signin-email"
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleInputChange}
                  className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500"
                  placeholder="john@example.com"
                  required
                />
              </div>

              <div>
                <div className="flex justify-between items-center mb-2">
                  <label htmlFor="signin-password" className="block text-sm font-medium text-gg-gray-300">Password</label>
                  <button
                    type="button"
                    onClick={() => { stopWaiting(); setShowForgotPassword(true) }}
                    className="text-sm text-gg-pink hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="signin-password"
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    value={formData.password}
                    onChange={handleInputChange}
                    className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500 pr-12"
                    placeholder="••••••••"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-gg-gray-500 hover:text-gg-gray-300"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                  </button>
                </div>
              </div>

              {error && (
                <p className="text-red-400 text-sm" role="alert">{error}</p>
              )}

              {(note || sendNote) && (
                <p className="text-gg-gray-300 text-sm" role="status" data-testid="signin-still-loading">{note || sendNote}</p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full flex items-center justify-center gap-2"
              >
                {note ? 'Loading your account...' : loading ? 'Signing in...' : 'Sign In'}
                <ArrowRight size={20} />
              </button>

              <p className="text-center text-gg-gray-500 text-sm">
                Don't have an account?{' '}
                <Link href="/signup" className="text-gg-pink hover:underline">Create one</Link>
              </p>
            </div>
          </form>
        )}

        {/* Forgot Password Form */}
        {!resetEmailSent && showForgotPassword && (
          <form onSubmit={handleForgotPassword} className="card">
            <div className="space-y-6">
              <div>
                <label htmlFor="signin-email-2" className="block text-sm font-medium text-gg-gray-300 mb-2">Email</label>
                <input
                  id="signin-email-2"
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleInputChange}
                  className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white placeholder-gg-gray-500"
                  placeholder="john@example.com"
                  required
                />
              </div>

              {error && (
                <p className="text-red-400 text-sm">{error}</p>
              )}

              {sendNote && (
                <p className="text-gg-gray-300 text-sm" role="status">{sendNote}</p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full flex items-center justify-center gap-2"
              >
                {loading ? 'Sending...' : 'Send Reset Link'}
                <ArrowRight size={20} />
              </button>

              <button
                type="button"
                onClick={() => { stopWaiting(); setShowForgotPassword(false) }}
                className="w-full text-center text-gg-gray-400 hover:text-white text-sm"
              >
                Back to Sign In
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}

export default function SignInPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-gg-black flex items-center justify-center">
        <div className="text-white">Loading...</div>
      </div>
    }>
      <SignInContent />
    </Suspense>
  )
}
