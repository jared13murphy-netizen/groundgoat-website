'use client'

import { useState, useEffect, useMemo, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Loader2, CheckCircle, XCircle, Eye, EyeOff } from 'lucide-react'
import { US_STATES, getCountiesForState, getStateAbbreviation } from '@/data/counties'
import { reach } from '@/lib/apiReach'
import { isStopped } from '@/lib/keepTrying'
import { useKeepReaching } from '@/lib/useKeepReaching'
import { createPageReporter } from '@/lib/pageOutcome'
import { safeStorage } from '@/lib/safeStorage'
import { clearResume } from '@/lib/signupResume'

const NOT_SAVED = 'Your password was not saved. For help, email info@groundgoat.com.'
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

function ResetPasswordForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const token = searchParams.get('token')
  // FIRST-TIME SETUP, NOT A RESET. A firm invite sends people here with
  // &setup=1 after an email whose button says "Set Up Your Account" — and
  // the page has always greeted them with "Reset Your Password" and
  // "Enter your new password below", for an account they have never had a
  // password on. The flag was added with the invite and the page never
  // read it (2026-08-31). Same form, same endpoint; only the wording
  // changes, so nothing about the reset flow moves.
  const isSetup = searchParams.get('setup') === '1'

  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState(false)
  const [error, setError] = useState('')
  // Owner 12/10: a firm user gives their home state and county HERE, on
  // their own account set-up (not on the firm admin's "add a user" form).
  // The server says whether this person still owes them; people who already
  // use Ground Goat are never asked.
  const [needsHome, setNeedsHome] = useState(false)
  const [homeState, setHomeState] = useState('')
  const [homeCounty, setHomeCounty] = useState('')
  const [counties, setCounties] = useState<string[]>([])
  // Waits and finishes on its own when our server does not answer.
  const { send, stop, note } = useKeepReaching(API_URL)
  const stopWaiting = () => { setError(''); if (stop()) setLoading(false) }
  // What this page ended up showing, told to our server (lib/pageOutcome,
  // 12/23). Observation only: it decides nothing on this page.
  const pageReport = useMemo(() => createPageReporter('reset_password', API_URL), [])
  useEffect(() => () => pageReport.stop(), [pageReport])

  useEffect(() => {
    if (!token) {
      setError('Invalid reset link. Please request a new password reset.')
      return
    }
    let live = true
    reach(API_URL, `/api/auth/reset-password/check?token=${encodeURIComponent(token)}`, {},
          { action: 'reset_check' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!live || !d) return
        if (d.needs_home) setNeedsHome(true)
      })
      .catch(() => {})
    return () => { live = false }
  }, [token])

  useEffect(() => {
    if (!homeState) { setCounties([]); return }
    // Same sources as the sign-up page: the built-in list shows at once, the
    // server's county table replaces it when it answers.
    setCounties(getCountiesForState(homeState))
    let live = true
    fetch(`${API_URL}/api/geo/counties?state=${encodeURIComponent(getStateAbbreviation(homeState))}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (live && d?.counties?.length) setCounties(d.counties) })
      .catch(() => {})
    return () => { live = false }
  }, [homeState])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (!password) {
      setError('Please enter a new password')
      return
    }

    if (password.length < 8) {
      setError('Password must be at least 8 characters')
      return
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match')
      return
    }

    if (needsHome && (!homeState || !homeCounty)) {
      setError('Please select your home state and county')
      return
    }

    setLoading(true)
    pageReport.begin()
    let over = false // changed or left while waiting: the button is back already

    try {
      // Is the link good right now? Asked first, so a lost answer below can
      // be told from an ended link, and the home boxes show if they are owed.
      const check = await send(`/api/auth/reset-password/check?token=${encodeURIComponent(token || '')}`, {}, { action: 'reset_check' })
      const link = check.ok ? await check.json().catch(() => null) : null
      const linkGood = link?.valid === true
      const checkedAt = Date.now()
      if (link?.needs_home && !needsHome) {
        setNeedsHome(true)
        setError('Please select your home state and county')
        setLoading(false)
        return
      }
      // Sent again by itself, by the second route too, until our server
      // answers (lib/keepReaching).
      const info: { repeated?: boolean } = {}
      const response = await send('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          new_password: password,
          ...(needsHome ? { home_state: getStateAbbreviation(homeState), home_county: homeCounty } : {}),
        }),
      }, { action: 'reset_password', info })
      // The first try's answer was lost but it got through: the link was
      // good a moment ago and is used up now, so the new password
      // is saved. Say so (the "Password Reset!" screen), never "expired".
      if (response.status === 400 && info.repeated && linkGood === true) {
        if (Date.now() - checkedAt > 5 * 60 * 1000) {
          // A long wait: the link may have ended by itself meanwhile.
          setError('This link is used or has ended. Sign in with your new password, or ask for a new link on the sign-in page.')
          pageReport.report('reset_failed', 'new password: 400 on a repeat after a long wait, a message is shown')
          return
        }
        setSuccess(true)
        pageReport.report('saved_sign_in_next', 'new password: 400 on a repeat, the link was good, so it was saved')
        return
      }

      if (response.ok) {
        // Owner 2026-09-01: setting a password signs you in — never hand
        // someone a login form right after they chose their password.
        // Same storage sequence as the signin page; if the backend is an
        // older build without tokens in this response, fall back to the
        // old "now sign in" success screen.
        const data = await response.json().catch(() => null)
        clearResume() // a sign-up left half done in this browser (12/28)
        // Storage refused: the password IS saved, so the "now sign in" screen.
        if (data?.access_token && safeStorage.set('auth_token', data.access_token)) {
          if (data.refresh_token) {
            safeStorage.set('refresh_token', data.refresh_token)
          }
          let meSeen = 'not read' // for the page report only
          try {
            const userResponse = await reach(API_URL, '/api/auth/me', {
              headers: { 'Authorization': `Bearer ${data.access_token}` },
            }, { action: 'reset_profile' })
            meSeen = String(userResponse.status)
            if (userResponse.ok) {
              safeStorage.set('user', JSON.stringify(await userResponse.json()))
            }
          } catch {
            /* profile fetch is a nicety — the session itself is stored */
          }
          pageReport.report('to_access', `new password: ${response.status}, signed in, who am I: ${meSeen}`, { left: true })
          router.push('/access')
          return
        }
        setSuccess(true)
        pageReport.report('saved_sign_in_next', `new password: ${response.status}, ${data?.access_token ? 'the browser refuses storage' : 'no sign-in in the answer'}`)
      } else {
        const data = await response.json().catch(() => null)
        const detail = typeof data?.detail === 'string' ? data.detail : ''
        // The server asked for a home state and county we were not showing
        // (the check above did not get through): show the two boxes now.
        if (/home state and county/i.test(detail)) setNeedsHome(true)
        setError(response.status >= 500 ? NOT_SAVED : detail || 'This link did not work. It may have expired.')
        pageReport.report('reset_failed', `new password: ${response.status}, a message is shown`)
      }
    } catch (err) {
      if (isStopped(err)) { over = true; return }
      setError(NOT_SAVED)
      pageReport.report('reset_failed', 'new password: page error, a message is shown')
    } finally {
      if (!over) setLoading(false)
    }
  }

  if (success) {
    return (
      <div className="min-h-screen bg-gg-black flex items-center justify-center px-6">
        <div className="max-w-md w-full text-center">
          <div className="w-20 h-20 bg-green-500/20 rounded-full flex items-center justify-center mx-auto mb-6">
            <CheckCircle className="text-green-500" size={40} />
          </div>
          <h1 className="font-display text-3xl font-bold text-white mb-4">
            Password Reset!
          </h1>
          <p className="text-gg-gray-400 mb-8">
            Your password has been successfully reset. You can now sign in with your new password.
          </p>
          <Link
            href="/signin"
            className="btn-primary inline-block px-8 py-3"
          >
            Sign In
          </Link>
        </div>
      </div>
    )
  }

  if (!token) {
    return (
      <div className="min-h-screen bg-gg-black flex items-center justify-center px-6">
        <div className="max-w-md w-full text-center">
          <div className="w-20 h-20 bg-red-500/20 rounded-full flex items-center justify-center mx-auto mb-6">
            <XCircle className="text-red-500" size={40} />
          </div>
          <h1 className="font-display text-3xl font-bold text-white mb-4">
            Invalid Link
          </h1>
          <p className="text-gg-gray-400 mb-8">
            {isSetup
              ? 'This invitation link is invalid or has expired. Ask your firm admin to send you a new one.'
              : 'This password reset link is invalid or has expired. Please request a new one.'}
          </p>
          <Link
            href="/signin"
            className="btn-primary inline-block px-8 py-3"
          >
            Back to Sign In
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gg-black flex items-center justify-center px-6">
      <div className="max-w-md w-full">
        <div className="text-center mb-8">
          <h1 className="font-display text-3xl font-bold text-white mb-2">
            {isSetup ? 'Set Up Your Account' : 'Reset Your Password'}
          </h1>
          <p className="text-gg-gray-400">
            {isSetup
              ? 'Choose a password and your Ground Goat account is ready.'
              : 'Enter your new password below.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="card">
          {error && (
            <div className="mb-6 p-4 bg-red-500/20 border border-red-500/50 rounded-lg text-red-400 text-sm">
              {error}
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label htmlFor="reset-password-new-password" className="block text-gg-gray-400 text-sm mb-2">
                New Password
              </label>
              <div className="relative">
                <input
                  id="reset-password-new-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); stopWaiting() }}
                  className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white pr-12 focus:border-gg-pink focus:outline-none"
                  placeholder="Enter new password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gg-gray-500 hover:text-white"
                >
                  {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="reset-password-confirm-password" className="block text-gg-gray-400 text-sm mb-2">
                Confirm Password
              </label>
              <input
                id="reset-password-confirm-password"
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => { setConfirmPassword(e.target.value); stopWaiting() }}
                className="w-full bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white focus:border-gg-pink focus:outline-none"
                placeholder="Confirm new password"
              />
            </div>

            {needsHome && (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="home-state" className="block text-gg-gray-400 text-sm mb-2">
                    Home State
                  </label>
                  <select
                    id="home-state"
                    value={homeState}
                    onChange={(e) => { setHomeState(e.target.value); setHomeCounty(''); stopWaiting() }}
                    className="w-full bg-white border border-gg-gray-300 rounded-lg px-3 py-3 text-black focus:border-gg-pink focus:outline-none"
                  >
                    <option value="">Select...</option>
                    {US_STATES.map(st => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="home-county" className="block text-gg-gray-400 text-sm mb-2">
                    Home County
                  </label>
                  <select
                    id="home-county"
                    value={homeCounty}
                    onChange={(e) => { setHomeCounty(e.target.value); stopWaiting() }}
                    disabled={!homeState}
                    className="w-full bg-white border border-gg-gray-300 rounded-lg px-3 py-3 text-black focus:border-gg-pink focus:outline-none disabled:opacity-60"
                  >
                    <option value="">{homeState ? 'Select...' : 'Select state first'}</option>
                    {counties.map(c => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {note && (
            <p className="text-gg-gray-300 text-sm mt-6" role="status">{note}</p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full btn-primary mt-6 py-3 flex items-center justify-center gap-2"
          >
            {loading ? (
              <>
                <Loader2 className="animate-spin" size={20} />
                {isSetup ? 'Setting up...' : 'Resetting...'}
              </>
            ) : (
              isSetup ? 'Set Up Account' : 'Reset Password'
            )}
          </button>

          <p className="text-center text-gg-gray-500 text-sm mt-6">
            Remember your password?{' '}
            <Link href="/signin" className="text-gg-pink hover:underline">
              Sign in
            </Link>
          </p>
        </form>
      </div>
    </div>
  )
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-gg-black flex items-center justify-center">
        <Loader2 className="animate-spin text-gg-pink" size={32} />
      </div>
    }>
      <ResetPasswordForm />
    </Suspense>
  )
}
